import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import type { SubscriberDelivery } from "fuchsiajs/runtime";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  postgresIdempotency,
  postgresOutbox,
  postgresTransaction,
  type PostgresPool,
} from "./index";

const OUTBOX_SQL = readFileSync(new URL("../outbox.sql", import.meta.url), "utf8");
const IDEMPOTENCY_SQL = readFileSync(new URL("../idempotency.sql", import.meta.url), "utf8");
const LEASE_MS = 60_000;

describe("PostgreSQL adapters", () => {
  let database: PGlite;
  let pool: PostgresPool;

  beforeAll(async () => {
    database = new PGlite();
    await database.exec(OUTBOX_SQL + IDEMPOTENCY_SQL);
    pool = poolOf(database);
  });

  afterEach(async () => {
    await pool.query("TRUNCATE fuchsia_outbox, fuchsia_idempotency");
  });

  afterAll(() => database.close());

  it("claims deliveries in the order they were added, and each one once", async () => {
    const outbox = postgresOutbox(pool);
    await add(delivery("first"), delivery("second"));

    const claims = [
      await outbox.claim(LEASE_MS),
      await outbox.claim(LEASE_MS),
      await outbox.claim(LEASE_MS),
    ];

    expect(claims).toEqual([
      { ...delivery("first"), attempt: 1 },
      { ...delivery("second"), attempt: 1 },
      null,
    ]);
  });

  it("discards deliveries when the transaction rolls back", async () => {
    const outbox = postgresOutbox(pool);
    const command = postgresTransaction(pool).run(async (tx) => {
      await outbox.add([delivery("first")], tx);
      throw new Error("command failed");
    });

    await expect(command).rejects.toThrow("command failed");

    expect(await outbox.claim(LEASE_MS)).toBeNull();
  });

  it("hands out a delivery again when its lease has ended", async () => {
    const outbox = postgresOutbox(pool);
    await add(delivery("first"));
    await outbox.claim(0);

    const secondClaim = await outbox.claim(LEASE_MS);

    expect(secondClaim).toEqual({ ...delivery("first"), attempt: 2 });
  });

  it("removes a completed delivery", async () => {
    const outbox = postgresOutbox(pool);
    await add(delivery("first"));
    const claimed = { ...delivery("first"), attempt: 1 };
    await outbox.claim(0);

    const completed = await postgresTransaction(pool).run((tx) => outbox.complete(claimed, tx));

    expect(completed).toBe(true);
    expect(await storedRows()).toEqual([]);
  });

  it("ignores a relay whose claim has been taken over", async () => {
    const outbox = postgresOutbox(pool);
    await add(delivery("first"));
    await outbox.claim(0);
    await outbox.claim(LEASE_MS);
    const outdated = { ...delivery("first"), attempt: 1 };

    const completed = await postgresTransaction(pool).run((tx) => outbox.complete(outdated, tx));
    await outbox.retry(outdated, 0, "outdated");
    await outbox.abandon(outdated, "outdated");

    expect(completed).toBe(false);
    expect(await outbox.claim(LEASE_MS)).toBeNull();
    expect(await storedRows()).toEqual([{ id: "first", last_error: null, abandoned: false }]);
  });

  it.each([
    { delayMs: 0, claimed: { ...delivery("first"), attempt: 2 } },
    { delayMs: 60_000, claimed: null },
  ])("makes a delivery due again after a delay of $delayMs ms", async ({ delayMs, claimed }) => {
    const outbox = postgresOutbox(pool);
    await add(delivery("first"));
    await outbox.claim(LEASE_MS);

    await outbox.retry({ ...delivery("first"), attempt: 1 }, delayMs, "timeout");

    expect(await outbox.claim(LEASE_MS)).toEqual(claimed);
  });

  it("does not hand out a delivery before its delay has passed", async () => {
    const outbox = postgresOutbox(pool);
    const later = { ...delivery("later"), delayMs: 60_000 };
    await postgresTransaction(pool).run((tx) => outbox.add([later, delivery("now")], tx));

    const claims = [await outbox.claim(LEASE_MS), await outbox.claim(LEASE_MS)];

    expect(claims).toEqual([{ ...delivery("now"), attempt: 1 }, null]);
  });

  it("keeps an abandoned delivery, but never hands it out", async () => {
    const outbox = postgresOutbox(pool);
    await add(delivery("first"));
    await outbox.claim(0);

    await outbox.abandon({ ...delivery("first"), attempt: 1 }, "gone");

    expect(await outbox.claim(LEASE_MS)).toBeNull();
    expect(await storedRows()).toEqual([{ id: "first", last_error: "gone", abandoned: true }]);
  });

  it("removes a connection from the pool when it cannot roll back", async () => {
    const released: unknown[] = [];
    const brokenPool: PostgresPool = {
      ...pool,
      connect: async () => ({
        query: async (text) => {
          if (text === "ROLLBACK") throw new Error("connection lost");
          return { rows: [], rowCount: 0 };
        },
        release: (error) => released.push(error),
      }),
    };

    const command = postgresTransaction(brokenPool).run(async () => {
      throw new Error("command failed");
    });

    await expect(command).rejects.toThrow("command failed");
    expect(released).toEqual([new Error("connection lost")]);
  });

  it("returns the receipt of a key after its transaction committed", async () => {
    const { run } = postgresTransaction(pool);
    const idempotency = postgresIdempotency();
    const receipt = { inputHash: "abc", output: { orderId: "ord_1" } };

    const first = await run(async (tx) => {
      const reserved = await idempotency.reserve("key_1", tx);
      await idempotency.save("key_1", receipt, tx);
      return reserved;
    });
    const second = await run((tx) => idempotency.reserve("key_1", tx));

    expect(first).toBeNull();
    expect(second).toEqual(receipt);
  });

  it("frees a key when its transaction rolls back", async () => {
    const { run } = postgresTransaction(pool);
    const idempotency = postgresIdempotency();
    const failed = run(async (tx) => {
      await idempotency.reserve("key_1", tx);
      throw new Error("command failed");
    });
    await expect(failed).rejects.toThrow("command failed");

    const reserved = await run((tx) => idempotency.reserve("key_1", tx));

    expect(reserved).toBeNull();
  });

  function delivery(id: string): SubscriberDelivery {
    return {
      id,
      subscriber: "notifications.alertAgents",
      event: { type: "TicketOpened", payload: { ticketId: "tkt_1" } },
      requestId: "req_1",
    };
  }

  async function add(...deliveries: SubscriberDelivery[]): Promise<void> {
    await postgresTransaction(pool).run((tx) => postgresOutbox(pool).add(deliveries, tx));
  }

  async function storedRows(): Promise<readonly unknown[]> {
    const { rows } = await pool.query(
      `SELECT id, last_error, abandoned_at IS NOT NULL AS abandoned FROM fuchsia_outbox`,
    );
    return rows;
  }

  /** PGlite is PostgreSQL in this process, with a single connection. */
  function poolOf(pglite: PGlite): PostgresPool {
    const query: PostgresPool["query"] = async (text, values) => {
      const { rows, affectedRows } = await pglite.query(text, values);
      return { rows, rowCount: affectedRows ?? null };
    };
    return { query, connect: async () => ({ query, release: () => undefined }) };
  }
});
