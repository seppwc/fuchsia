import { readFileSync } from "node:fs";
import pg from "pg";
import type { SubscriberDelivery } from "fuchsiajs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  postgresIdempotency,
  postgresOutbox,
  postgresTransaction,
  type PostgresClient,
  type PostgresPool,
} from "./index";

const SERVER_URL = process.env.FUCHSIA_TEST_POSTGRES_URL;
const SCHEMA = "fuchsia_real_server_test";
const TABLES = ["../outbox.sql", "../idempotency.sql"]
  .map((path) => readFileSync(new URL(path, import.meta.url), "utf8"))
  .join("\n");
const LEASE_MS = 60_000;
/** Fails a query that waits for a lock when it should not. */
const STATEMENT_TIMEOUT_MS = 3_000;
const SERIALIZATION_FAILURE = "40001";

if (process.env.CI && !SERVER_URL) {
  throw new Error("Set FUCHSIA_TEST_POSTGRES_URL in CI, so that these tests are not skipped.");
}

describe.skipIf(!SERVER_URL)("PostgreSQL adapters on a server with several connections", () => {
  const pool = createPool();

  beforeAll(async () => {
    await pool.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await pool.query(TABLES);
    await pool.query("CREATE TABLE effects (name TEXT NOT NULL)");
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE fuchsia_outbox, fuchsia_idempotency, effects");
  });

  afterAll(async () => {
    await pool.query(`DROP SCHEMA ${SCHEMA} CASCADE`);
    await pool.end();
  });

  describe("postgresOutbox()", () => {
    it("gives a relay another delivery while the first is still being claimed", async () => {
      await add(delivery("first"), delivery("second"));

      const claims = await withOpenTransaction(async (client) => [
        await postgresOutbox(poolOn(client)).claim(LEASE_MS),
        await postgresOutbox(pool).claim(LEASE_MS),
      ]);

      expect(claims.map((claim) => claim?.id)).toEqual(["first", "second"]);
    });

    it("gives each delivery to one of many relays that claim at once", async () => {
      const ids = Array.from({ length: 40 }, (_, index) => `delivery_${index}`);
      await add(...ids.map(delivery));

      const claims = await Promise.all(ids.map(() => postgresOutbox(pool).claim(LEASE_MS)));

      expect(claims.map((claim) => claim?.id).sort()).toEqual([...ids].sort());
    });

    it("undoes a subscriber whose lease ended while it ran", async () => {
      const outbox = postgresOutbox(pool);
      await add(delivery("first"));
      const slow = { ...delivery("first"), attempt: 1 };
      await outbox.claim(0);

      const slowRun = postgresTransaction(pool).run(async (tx) => {
        await addEffect("slow", tx);
        await outbox.claim(LEASE_MS);
        if (!(await outbox.complete(slow, tx))) throw new Error("lease ended");
      });

      await expect(slowRun).rejects.toThrow("lease ended");
      expect(await effects()).toEqual([]);
    });

    it("does not hand out a delivery that is being completed, although its lease ended", async () => {
      const outbox = postgresOutbox(pool);
      await add(delivery("first"));
      await outbox.claim(0);

      const claimedMeanwhile = await postgresTransaction(pool).run(async (tx) => {
        await outbox.complete({ ...delivery("first"), attempt: 1 }, tx);
        return outbox.claim(LEASE_MS);
      });

      expect(claimedMeanwhile).toBeNull();
      expect(await outbox.claim(LEASE_MS)).toBeNull();
    });
  });

  describe("postgresIdempotency()", () => {
    const receipt = { inputHash: "abc", output: { orderId: "ord_1" } };

    it("lets a second request wait for the first, and gives it the receipt", async () => {
      const { reserve, save } = postgresIdempotency();

      const second = await withOpenTransaction(async (first) => {
        await reserve("key_1", first);
        const waiting = postgresTransaction(pool).run((tx) => reserve("key_1", tx));
        await waitForBlockedQuery();
        await save("key_1", receipt, first);
        return { waiting };
      });

      expect(await second.waiting).toEqual(receipt);
    });

    it("lets the second request run the command if the first rolls back", async () => {
      const { reserve } = postgresIdempotency();
      const first = await pool.connect();
      await first.query("BEGIN");
      await reserve("key_1", first);

      const second = postgresTransaction(pool).run((tx) => reserve("key_1", tx));
      await waitForBlockedQuery();
      await first.query("ROLLBACK");
      first.release();

      expect(await second).toBeNull();
    });

    it("rejects the second request under REPEATABLE READ, instead of running it twice", async () => {
      const { reserve } = postgresIdempotency();
      const strictPool = createPool("-c default_transaction_isolation=repeatable\\ read");

      const second = await withOpenTransaction(async (first) => {
        await reserve("key_1", first);
        const waiting = postgresTransaction(strictPool).run((tx) => reserve("key_1", tx));
        const failure = waiting.catch((error: unknown) => error);
        await waitForBlockedQuery();
        return { failure };
      });

      expect(await second.failure).toMatchObject({ code: SERIALIZATION_FAILURE });
      await strictPool.end();
    });
  });

  function createPool(options = ""): pg.Pool {
    return new pg.Pool({
      connectionString: SERVER_URL,
      statement_timeout: STATEMENT_TIMEOUT_MS,
      options: `-c search_path=${SCHEMA} ${options}`,
    });
  }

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

  async function addEffect(name: string, tx: unknown): Promise<void> {
    await (tx as PostgresClient).query("INSERT INTO effects (name) VALUES ($1)", [name]);
  }

  async function effects(): Promise<readonly unknown[]> {
    return (await pool.query("SELECT name FROM effects")).rows;
  }

  /** Commits only after `use`, so that others meet the locks of the transaction. */
  function withOpenTransaction<T>(use: (client: PostgresClient) => Promise<T>): Promise<T> {
    return postgresTransaction(pool).run((tx) => use(tx as PostgresClient));
  }

  function poolOn(client: PostgresClient): PostgresPool {
    return { query: (text, values) => client.query(text, values), connect: async () => client };
  }

  /** Resolves once a query of these tests waits for a lock of another connection. */
  async function waitForBlockedQuery(): Promise<void> {
    await vi.waitFor(async () => {
      const { rowCount } = await pool.query(
        `SELECT pid FROM pg_stat_activity
         WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`,
      );
      expect(rowCount).toBe(1);
    });
  }
});
