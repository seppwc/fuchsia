import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { event, saga, step, t, type DomainEvent } from "fuchsiajs";
import { OutboxRecorder, OutboxRelay, type SagaRecord } from "fuchsiajs/runtime";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { postgresOutbox, postgresSagas, postgresTransaction, type PostgresPool } from "./index";

const SCHEMA_SQL = ["../outbox.sql", "../sagas.sql"]
  .map((path) => readFileSync(new URL(path, import.meta.url), "utf8"))
  .join("\n");
const PLACED_AT = new Date("2026-01-02T03:04:05.000Z");

const OrderPlaced = event("OrderPlaced", t.object({ orderId: t.string(), placedAt: t.date() }));
const PaymentTaken = event("PaymentTaken", t.object({ orderId: t.string() }));
const OrderState = t.object({ id: t.string(), placedAt: t.date() });

const NOT_STARTED: SagaRecord = {
  saga: "orders.fulfil",
  id: "ord_1",
  status: "notStarted",
  state: null,
  step: null,
  completed: [],
  toUndo: [],
  failure: null,
  earlyEvents: [{ type: "PaymentTaken", payload: { orderId: "ord_1" } }],
};
const UNDOING: SagaRecord = {
  ...NOT_STARTED,
  status: "undoing",
  state: { id: "ord_1", total: 40 },
  completed: ["reserve", "charge"],
  toUndo: ["charge", "reserve"],
  failure: { step: "ship", error: "refused", data: { reason: "too heavy" } },
  earlyEvents: [],
};

describe("postgresSagas()", () => {
  let database: PGlite;
  let pool: PostgresPool;

  beforeAll(async () => {
    database = new PGlite();
    await database.exec(SCHEMA_SQL);
    pool = poolOf(database);
  });

  afterEach(async () => {
    await pool.query("TRUNCATE fuchsia_outbox, fuchsia_sagas");
  });

  afterAll(() => database.close());

  it("returns a saga as it was created, and then as it was saved", async () => {
    const { run } = postgresTransaction(pool);
    const sagas = postgresSagas();

    await run((tx) => sagas.create(NOT_STARTED, tx));
    const created = await run((tx) => sagas.load("orders.fulfil", "ord_1", tx));
    await run((tx) => sagas.save(UNDOING, tx));
    const saved = await run((tx) => sagas.load("orders.fulfil", "ord_1", tx));

    expect(created).toEqual(NOT_STARTED);
    expect(saved).toEqual(UNDOING);
  });

  it("does not replace a saga that exists", async () => {
    const { run } = postgresTransaction(pool);
    const sagas = postgresSagas();
    await run((tx) => sagas.create(UNDOING, tx));

    const created = await run((tx) => sagas.create(NOT_STARTED, tx));

    expect(created).toBe(false);
    expect(await run((tx) => sagas.load("orders.fulfil", "ord_1", tx))).toEqual(UNDOING);
  });

  it.each([
    { saga: "orders.fulfil", id: "ord_2" },
    { saga: "orders.cancel", id: "ord_1" },
  ])("keeps $saga $id apart from another saga", async ({ saga: name, id }) => {
    const { run } = postgresTransaction(pool);
    await run((tx) => postgresSagas().create(NOT_STARTED, tx));

    const other = await run((tx) => postgresSagas().load(name, id, tx));

    expect(other).toBeNull();
  });

  it("refuses to save a saga that was deleted", async () => {
    const save = postgresTransaction(pool).run((tx) => postgresSagas().save(UNDOING, tx));

    await expect(save).rejects.toThrow("was deleted while it was in use");
  });

  it("runs a saga to its end through the outbox", async () => {
    const log: string[] = [];

    await runSaga({ timeoutSeconds: 60, log }, [
      OrderPlaced.create({ orderId: "ord_1", placedAt: PLACED_AT }),
      PaymentTaken.create({ orderId: "ord_1" }),
    ]);

    expect(await storedSagas()).toEqual([{ id: "ord_1", status: "done" }]);
    expect(log).toEqual(["reserve", "charge"]);
  });

  it("undoes a saga whose timeout has passed", async () => {
    const log: string[] = [];

    await runSaga({ timeoutSeconds: 0.05, log }, [
      OrderPlaced.create({ orderId: "ord_1", placedAt: PLACED_AT }),
    ]);

    expect(await storedSagas()).toEqual([{ id: "ord_1", status: "failed" }]);
    expect(log).toEqual(["reserve", "charge", "undo charge 2026-01-02T03:04:05.000Z", "undo reserve"]);
  });

  async function runSaga(
    { timeoutSeconds, log }: { readonly timeoutSeconds: number; readonly log: string[] },
    events: readonly DomainEvent[],
  ): Promise<void> {
    const fulfil = saga({
      on: OrderPlaced,
      state: OrderState,
      initialState: ({ orderId, placedAt }) => ({ id: orderId, placedAt }),
      steps: [
        step("reserve", {
          state: OrderState,
          errors: {},
          uses: {},
          run({ ok }) {
            log.push("reserve");
            return ok();
          },
          undo: () => log.push("undo reserve"),
        }),
        step("charge", {
          state: OrderState,
          errors: {},
          uses: {},
          run({ ok }) {
            log.push("charge");
            return ok();
          },
          waitFor: (when) => [
            when(PaymentTaken, { id: ({ orderId }) => orderId, run: ({ ok }) => ok() }),
          ],
          timeout: { seconds: timeoutSeconds },
          undo: ({ state }) => log.push(`undo charge ${state.placedAt.toISOString()}`),
        }),
      ],
      uses: {},
      examples: [
        {
          name: "is not run here",
          start: { orderId: "ord_1", placedAt: PLACED_AT },
          expect: { error: "timedOut", undone: ["charge", "reserve"] },
        },
      ],
    });
    const transaction = postgresTransaction(pool);
    const options = {
      subscribers: {},
      sagas: { "orders.fulfil": fulfil },
      store: postgresOutbox(pool),
    };
    await transaction.run((tx) => new OutboxRecorder(options).record(events, tx, "req_1"));

    const relay = new OutboxRelay({
      ...options,
      sagaStore: postgresSagas(),
      transaction,
      pollIntervalMs: 5,
    });
    relay.start();
    await vi.waitFor(async () =>
      expect(["done", "failed"]).toContain((await storedSagas())[0]?.status),
    );
    await relay.stop();
  }

  async function storedSagas(): Promise<readonly { id: string; status: string }[]> {
    const { rows } = await pool.query("SELECT id, status FROM fuchsia_sagas");
    return rows as readonly { id: string; status: string }[];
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
