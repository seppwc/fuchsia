import { setTimeout as wait } from "node:timers/promises";
import { event, saga, step, t, type DomainEvent } from "fuchsiajs";
import { OutboxRecorder, OutboxRelay, type SagaRecord } from "fuchsiajs/runtime";
import { MongoClient } from "mongodb";
import { afterAll, afterEach, describe, expect, inject, it, vi } from "vitest";
import { mongoOutbox, mongoSagas, mongoTransaction } from "./index";

const PLACED_AT = new Date("2026-01-02T03:04:05.000Z");
/** A saga takes several transactions, which are slow on a busy machine. Less than the test timeout of Vitest. */
const SAGA_END_TIMEOUT_MS = 4_000;

const OrderPlaced = event(
  "OrderPlaced",
  t.object({ orderId: t.string(), placedAt: t.date() }),
);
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
  state: { id: "ord_1", $total: { "a.b": 40 } },
  completed: ["reserve", "charge"],
  toUndo: ["charge", "reserve"],
  failure: { step: "ship", error: "refused", data: { reason: "too heavy" } },
  earlyEvents: [],
};

describe("mongoSagas()", () => {
  const client = new MongoClient(inject("mongoUrl"));
  const database = client.db("sagas_test");
  const sagas = mongoSagas(database);
  const transaction = mongoTransaction(client);
  const { run } = transaction;

  afterEach(async () => {
    await database.collection("fuchsia_outbox").deleteMany();
    await database.collection("fuchsia_sagas").deleteMany();
  });

  afterAll(() => client.close());

  it("returns a saga as it was created, and then as it was saved", async () => {
    await run((tx) => sagas.create(NOT_STARTED, tx));
    const created = await run((tx) => sagas.load("orders.fulfil", "ord_1", tx));
    await run((tx) => sagas.save(UNDOING, tx));
    const saved = await run((tx) => sagas.load("orders.fulfil", "ord_1", tx));

    expect(created).toEqual(NOT_STARTED);
    expect(saved).toEqual(UNDOING);
  });

  it("does not replace a saga that exists", async () => {
    await run((tx) => sagas.create(UNDOING, tx));

    const created = await run((tx) => sagas.create(NOT_STARTED, tx));

    expect(created).toBe(false);
    expect(await run((tx) => sagas.load("orders.fulfil", "ord_1", tx))).toEqual(
      UNDOING,
    );
  });

  it.each([
    { saga: "orders.fulfil", id: "ord_2" },
    { saga: "orders.cancel", id: "ord_1" },
  ])("keeps $saga $id apart from another saga", async ({ saga: name, id }) => {
    await run((tx) => sagas.create(NOT_STARTED, tx));

    const other = await run((tx) => sagas.load(name, id, tx));

    expect(other).toBeNull();
  });

  it("refuses to save a saga that was deleted", async () => {
    const save = run((tx) => sagas.save(UNDOING, tx));

    await expect(save).rejects.toThrow("was deleted while it was in use");
  });

  it("locks a loaded saga until its transaction ends", async () => {
    await run((tx) => sagas.create(NOT_STARTED, tx));
    const log: string[] = [];
    let second: Promise<unknown> | undefined;

    await run(async (tx) => {
      await sagas.load("orders.fulfil", "ord_1", tx);
      second = run(async (otherTx) => {
        await sagas.load("orders.fulfil", "ord_1", otherTx);
        log.push("second loaded");
      });
      await wait(100);
      log.push("first ends");
    });
    await second;

    expect(log).toEqual(["first ends", "second loaded"]);
  });

  it("lets only one of the transactions that create the same saga do so", async () => {
    const createOrLoad = () =>
      run(async (tx) => {
        const created = await sagas.create(NOT_STARTED, tx);
        return {
          created,
          loaded: await sagas.load("orders.fulfil", "ord_1", tx),
        };
      });

    const results = await Promise.all([createOrLoad(), createOrLoad()]);

    expect(results.map(({ created }) => created).sort()).toEqual([false, true]);
    expect(results.map(({ loaded }) => loaded)).toEqual([
      NOT_STARTED,
      NOT_STARTED,
    ]);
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
    expect(log).toEqual([
      "reserve",
      "charge",
      "undo charge 2026-01-02T03:04:05.000Z",
      "undo reserve",
    ]);
  });

  async function runSaga(
    {
      timeoutSeconds,
      log,
    }: { readonly timeoutSeconds: number; readonly log: string[] },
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
            when(PaymentTaken, {
              id: ({ orderId }) => orderId,
              run: ({ ok }) => ok(),
            }),
          ],
          timeout: { seconds: timeoutSeconds },
          undo: ({ state }) =>
            log.push(`undo charge ${state.placedAt.toISOString()}`),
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
    const options = {
      subscribers: {},
      sagas: { "orders.fulfil": fulfil },
      store: mongoOutbox(database),
    };
    await run((tx) => new OutboxRecorder(options).record(events, tx, "req_1"));

    const relay = new OutboxRelay({
      ...options,
      sagaStore: sagas,
      transaction,
      pollIntervalMs: 5,
    });
    relay.start();
    try {
      await vi.waitFor(
        async () =>
          expect(["done", "failed"]).toContain(
            (await storedSagas())[0]?.status,
          ),
        { timeout: SAGA_END_TIMEOUT_MS },
      );
    } finally {
      await relay.stop();
    }
  }

  async function storedSagas(): Promise<
    readonly { id: string; status: string }[]
  > {
    const documents = await database
      .collection<{ _id: { id: string }; status: string }>("fuchsia_sagas")
      .find()
      .toArray();
    return documents.map(({ _id, status }) => ({ id: _id.id, status }));
  }
});
