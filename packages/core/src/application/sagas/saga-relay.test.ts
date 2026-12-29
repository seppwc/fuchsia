import { afterEach, describe, expect, it, vi } from "vitest";
import { aggregate } from "../../domain/aggregates/aggregate";
import { event, type DomainEvent } from "../../domain/events/event";
import { t, type Infer } from "../../schema/t";
import { OutboxRecorder, type ClaimedDelivery, type OutboxStore } from "../events/outbox";
import type { Observe } from "../observation";
import { DeliveryAbandonedError, OutboxRelay } from "../events/outbox-relay";
import { adapter } from "../ports/ports";
import { repository } from "../ports/repository";
import { subscriber } from "../subscribers/subscriber";
import type { SubscriberRecord } from "../subscribers/subscriber-runner";
import type { TransactionPort } from "../transaction";
import { saga, type SagaDefinition, type SagaFailure } from "./saga";
import type { OutgoingDelivery } from "./saga-deliveries";
import type { SagaRecord, SagaStore } from "./saga-store";
import { step, type StepDefinition } from "./step";

const PLACED_AT = new Date("2026-01-02T03:04:05.000Z");
const HOUR_MS = 3_600_000;

const OrderPlaced = event("OrderPlaced", t.object({ orderId: t.string(), placedAt: t.date() }));
const PaymentTaken = event("PaymentTaken", t.object({ orderId: t.string(), paymentId: t.string() }));
const PaymentDeclined = event("PaymentDeclined", t.object({ orderId: t.string(), at: t.date() }));
const StockReserved = event("StockReserved", t.object({ orderId: t.string() }));

const OrderState = t.object({
  id: t.string(),
  placedAt: t.date(),
  paymentId: t.optional(t.string()),
});

const Reservation = aggregate("Reservation", {
  state: t.object({ id: t.string() }),
  errors: {},
  actions: {
    reserve({ state, emit }) {
      emit(StockReserved.create({ orderId: state.id }));
      return state;
    },
  },
});
const ReservationRepository = repository(Reservation);

describe("sagas", () => {
  const relays: OutboxRelay[] = [];

  afterEach(async () => {
    await Promise.all(relays.splice(0).map((relay) => relay.stop()));
  });

  it("runs the steps in order, and merges what they return into the state", async () => {
    const log: string[] = [];
    const { emit, statusOf, database } = startSagas({
      steps: [
        simpleStep("reserve", log),
        chargeStep(log),
        step("confirm", {
          state: OrderState,
          errors: {},
          uses: {},
          run({ state, ok }) {
            log.push(`confirm ${state.paymentId} ${state.placedAt.toISOString()}`);
            return ok();
          },
          undo: "none",
        }),
      ],
    });

    await emit(orderPlaced("ord_1"));
    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("waiting"));
    await emit(PaymentTaken.create({ orderId: "ord_1", paymentId: "pay_1" }));

    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("done"));
    expect(log).toEqual(["reserve", "charge", "confirm pay_1 2026-01-02T03:04:05.000Z"]);
    expect(database.outbox.map(({ delivery }) => delivery.event.type)).toEqual(["saga:timeout"]);
  });

  it("lets observe wrap every step, undo, and onFailed", async () => {
    const observed: unknown[] = [];
    const { emit, statusOf } = startSagas({
      steps: [simpleStep("reserve", []), simpleStep("charge", [], { fails: true })],
      onFailed: () => undefined,
      observe: async ({ kind, name, event, step: stepName }, run) => {
        await run();
        observed.push([kind, name, event, stepName]);
      },
    });

    await emit(orderPlaced("ord_1"));

    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("failed"));
    await vi.waitFor(() =>
      expect(observed).toEqual([
        ["saga", "orders.fulfil", "OrderPlaced", undefined],
        ["saga", "orders.fulfil", "saga:run", "reserve"],
        ["saga", "orders.fulfil", "saga:run", "charge"],
        ["saga", "orders.fulfil", "saga:undo", "reserve"],
        ["saga", "orders.fulfil", "saga:onFailed", undefined],
      ]),
    );
  });

  it("undoes earlier steps from last to first when a step fails, and then runs onFailed", async () => {
    const log: string[] = [];
    const { emit, statusOf } = startSagas({
      steps: [
        simpleStep("first", log),
        simpleStep("second", log, { undo: "none" }),
        simpleStep("third", log),
        simpleStep("fourth", log, { fails: true }),
        simpleStep("fifth", log),
      ],
      onFailed: ({ step: failedStep, error }) => log.push(`onFailed ${failedStep} ${error}`),
    });

    await emit(orderPlaced("ord_1"));

    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("failed"));
    expect(log).toEqual([
      "first",
      "second",
      "third",
      "fourth",
      "undo third",
      "undo first",
      "onFailed fourth rejected",
    ]);
  });

  it("does not undo a waiting step that an event fails, and passes on the data of the error", async () => {
    const log: string[] = [];
    const failures: SagaFailure[] = [];
    const { emit, statusOf } = startSagas({
      steps: [simpleStep("reserve", log), chargeStep(log)],
      onFailed: (failure) => failures.push(failure),
    });

    await emit(orderPlaced("ord_1"));
    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("waiting"));
    await emit(PaymentDeclined.create({ orderId: "ord_1", at: PLACED_AT }));

    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("failed"));
    expect(log).toEqual(["reserve", "charge", "undo reserve"]);
    expect(failures).toEqual([{ step: "charge", error: "declined", data: { at: PLACED_AT } }]);
  });

  it("also undoes the step that timed out, and ignores its event afterwards", async () => {
    const log: string[] = [];
    const { emit, statusOf, database } = startSagas({
      steps: [simpleStep("reserve", log), chargeStep(log)],
    });
    await emit(orderPlaced("ord_1"));
    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("waiting"));

    database.now += 24 * HOUR_MS;
    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("failed"));
    await emit(PaymentTaken.create({ orderId: "ord_1", paymentId: "pay_1" }));
    await vi.waitFor(() => expect(database.outbox).toEqual([]));

    expect(statusOf("ord_1")).toBe("failed");
    expect(log).toEqual(["reserve", "charge", "undo charge", "undo reserve"]);
  });

  it("retries a step that throws with the same key, and undoes it too after the last attempt", async () => {
    const log: string[] = [];
    const keys = new Set<string>();
    const reported: unknown[] = [];
    const { emit, statusOf } = startSagas({
      maxAttempts: 3,
      reported,
      steps: [
        simpleStep("reserve", log),
        step("ship", {
          state: OrderState,
          errors: {},
          uses: {},
          run({ idempotencyKey }) {
            log.push("ship");
            keys.add(idempotencyKey);
            throw new Error("carrier is down");
          },
          undo: () => log.push("undo ship"),
        }),
      ],
      onFailed: ({ error }) => log.push(`onFailed ${error}`),
    });

    await emit(orderPlaced("ord_1"));

    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("failed"));
    expect(log).toEqual([
      "reserve",
      "ship",
      "ship",
      "ship",
      "undo ship",
      "undo reserve",
      "onFailed retriesExhausted",
    ]);
    expect(keys.size).toBe(1);
    expect(reported.at(-1)).toBeInstanceOf(DeliveryAbandonedError);
  });

  it("reports an undo that keeps throwing, and does not skip it", async () => {
    const log: string[] = [];
    const { emit, statusOf, database } = startSagas({
      maxAttempts: 2,
      steps: [
        simpleStep("first", log),
        simpleStep("second", log, {
          undo: () => {
            throw new Error("warehouse is down");
          },
        }),
        simpleStep("third", log, { fails: true }),
      ],
    });

    await emit(orderPlaced("ord_1"));

    await vi.waitFor(() => expect(database.abandoned).toEqual(["Error: warehouse is down"]));
    expect(statusOf("ord_1")).toBe("undoing");
    expect(log).not.toContain("undo first");
  });

  it("keeps an event that happens before the saga has started", async () => {
    const log: string[] = [];
    const { emit, statusOf } = startSagas({ steps: [chargeStep(log)] });

    await emit(PaymentTaken.create({ orderId: "ord_1", paymentId: "pay_1" }));
    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("notStarted"));
    await emit(orderPlaced("ord_1"));

    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("done"));
  });

  it("continues with a saga that another transaction creates at the same moment", async () => {
    const reported: unknown[] = [];
    const { emit, statusOf, database } = startSagas({ steps: [chargeStep([])], reported });
    database.hiddenLoads = 1;
    database.sagas.push({
      ...recordInStep("ord_1", "charge"),
      status: "notStarted",
      earlyEvents: [PaymentTaken.create({ orderId: "ord_1", paymentId: "pay_1" })],
    });

    await emit(orderPlaced("ord_1"));

    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("done"));
    expect(reported).toEqual([]);
  });

  it("starts one saga for each id, however often the event arrives", async () => {
    const log: string[] = [];
    const { emit, statusOf, database } = startSagas({ steps: [simpleStep("reserve", log)] });

    await emit(orderPlaced("ord_1"));
    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("done"));
    await emit(orderPlaced("ord_1"));
    await emit(orderPlaced("ord_2"));
    await vi.waitFor(() => expect(statusOf("ord_2")).toBe("done"));

    expect(database.outbox).toEqual([]);
    expect(log).toEqual(["reserve", "reserve"]);
  });

  it("sends the events of an aggregate that a step saves to subscribers", async () => {
    const received: string[] = [];
    const { emit } = startSagas({
      steps: [savingStep({ fails: false })],
      subscribers: {
        "mail.notify": subscriber({
          on: StockReserved,
          uses: {},
          run: ({ event: { payload } }) => void received.push(payload.orderId),
        }),
      },
    });

    await emit(orderPlaced("ord_1"));

    await vi.waitFor(() => expect(received).toEqual(["ord_1"]));
  });

  it("traces every step to the request that started the saga", async () => {
    const requestIds: string[] = [];
    const { emit, statusOf } = startSagas({
      requestIds,
      steps: [simpleStep("first", []), savingStep({ fails: false })],
    });

    await emit(orderPlaced("ord_1"));

    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("done"));
    expect(requestIds).toEqual(["req_1"]);
  });

  it("rolls back what a step saved before it failed", async () => {
    const { emit, statusOf, database } = startSagas({ steps: [savingStep({ fails: true })] });

    await emit(orderPlaced("ord_1"));

    await vi.waitFor(() => expect(statusOf("ord_1")).toBe("failed"));
    expect(database.reservations).toEqual([]);
  });

  it("reports a running saga whose step was renamed, instead of guessing", async () => {
    const log: string[] = [];
    const reported: unknown[] = [];
    const { emit, database } = startSagas({
      maxAttempts: 1,
      reported,
      steps: [simpleStep("reserveStock", log)],
    });
    database.sagas.push(recordInStep("ord_1", "reserve"));

    await emit({ type: "saga:run", payload: { sagaId: "ord_1", step: "reserve" } });

    await vi.waitFor(() => expect(database.abandoned).toHaveLength(1));
    expect(database.abandoned[0]).toMatch(/no step "reserve"/);
    expect(log).toEqual([]);
  });

  it("requires a saga store to run sagas", () => {
    const database = new FakeDatabase();

    expect(
      () =>
        new OutboxRelay({
          subscribers: {},
          sagas: { "orders.fulfil": fulfilOrder({ steps: [chargeStep([])] }) },
          store: database.outboxStore,
          transaction: database.transaction,
        }),
    ).toThrow(/requires a sagaStore/);
  });

  function orderPlaced(orderId: string): DomainEvent {
    return OrderPlaced.create({ orderId, placedAt: PLACED_AT });
  }

  type OrderStep = StepDefinition<string, Infer<typeof OrderState>>;

  function simpleStep(
    name: string,
    log: string[],
    {
      fails = false,
      undo = () => log.push(`undo ${name}`),
    }: { readonly fails?: boolean; readonly undo?: "none" | (() => unknown) } = {},
  ) {
    return step(name, {
      state: OrderState,
      errors: { rejected: t.void() },
      uses: {},
      run({ ok, fail }) {
        log.push(name);
        return fails ? fail.rejected() : ok();
      },
      undo,
    });
  }

  function chargeStep(log: string[]) {
    return step("charge", {
      state: OrderState,
      errors: { declined: t.object({ at: t.date() }) },
      uses: {},
      run({ ok }) {
        log.push("charge");
        return ok();
      },
      waitFor: (when) => [
        when(PaymentTaken, {
          id: ({ orderId }) => orderId,
          run: ({ event: { payload }, ok }) => ok({ paymentId: payload.paymentId }),
        }),
        when(PaymentDeclined, {
          id: ({ orderId }) => orderId,
          run: ({ event: { payload }, fail }) => fail.declined({ at: payload.at }),
        }),
      ],
      timeout: { hours: 24 },
      undo: () => log.push("undo charge"),
    });
  }

  function savingStep({ fails }: { readonly fails: boolean }) {
    return step("reserve", {
      state: OrderState,
      errors: { rejected: t.void() },
      uses: { reservations: ReservationRepository },
      async run({ state, uses, ok, fail }) {
        const reservation = Reservation.create({ id: state.id });
        reservation.reserve();
        await uses.reservations.save(reservation);
        return fails ? fail.rejected() : ok();
      },
      undo: "none",
    });
  }

  function fulfilOrder({
    steps,
    onFailed,
  }: {
    readonly steps: readonly unknown[];
    readonly onFailed?: (failure: SagaFailure) => unknown;
  }): SagaDefinition {
    return saga({
      on: OrderPlaced,
      state: OrderState,
      initialState: ({ orderId, placedAt }) => ({ id: orderId, placedAt }),
      steps: steps as readonly OrderStep[],
      uses: {},
      ...(onFailed ? { onFailed: ({ failure }) => onFailed(failure) } : {}),
      examples: [
        {
          name: "is not run here",
          start: { orderId: "ord_1", placedAt: PLACED_AT },
          expect: { error: "timedOut", undone: [] },
        },
      ],
    });
  }

  function startSagas({
    steps,
    onFailed,
    subscribers = {},
    maxAttempts,
    observe,
    reported = [],
    requestIds = [],
  }: {
    readonly steps: readonly unknown[];
    readonly onFailed?: (failure: SagaFailure) => unknown;
    readonly subscribers?: SubscriberRecord;
    readonly maxAttempts?: number;
    readonly observe?: Observe;
    readonly reported?: unknown[];
    readonly requestIds?: string[];
  }) {
    const database = new FakeDatabase();
    const sagas = { "orders.fulfil": fulfilOrder({ steps, onFailed }) };
    const options = { subscribers, sagas, store: database.outboxStore };
    const relay = new OutboxRelay({
      ...options,
      sagaStore: database.sagaStore,
      transaction: database.transaction,
      adapters: [
        adapter(ReservationRepository, ({ requestId }) => ({
          get: async () => null,
          save: async ({ state }) => {
            database.reservations.push(state.id);
            requestIds.push(requestId);
          },
        })),
      ],
      pollIntervalMs: 2,
      maxAttempts,
      observe,
      onError: (error) => reported.push(error),
    });
    relay.start();
    relays.push(relay);

    const recorder = new OutboxRecorder(options);
    return {
      database,
      statusOf: (id: string) => database.sagas.find((record) => record.id === id)?.status,
      emit: (domainEvent: DomainEvent) =>
        domainEvent.type.startsWith("saga:")
          ? database.outboxStore.add(
              [
                {
                  id: "message",
                  subscriber: "saga:orders.fulfil",
                  event: domainEvent,
                  requestId: "req_1",
                },
              ],
              undefined,
            )
          : recorder.record([domainEvent], undefined, "req_1"),
    };
  }

  function recordInStep(id: string, stepName: string): SagaRecord {
    return {
      saga: "orders.fulfil",
      id,
      status: "running",
      state: { id, placedAt: PLACED_AT },
      step: stepName,
      completed: [],
      toUndo: [],
      failure: null,
      earlyEvents: [],
    };
  }
});

interface OutboxEntry {
  readonly delivery: OutgoingDelivery;
  readonly attempt: number;
  readonly dueAt: number;
}

function throughJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Rolls back, stores everything as JSON, and retries at once. Its clock only moves by hand. */
class FakeDatabase {
  now = 0;
  outbox: OutboxEntry[] = [];
  sagas: SagaRecord[] = [];
  reservations: string[] = [];
  readonly abandoned: string[] = [];
  /** How many loads miss a saga, as if it were created right after them. */
  hiddenLoads = 0;

  readonly transaction: TransactionPort = {
    run: async (fn) => {
      const { outbox, sagas, reservations } = this;
      this.outbox = [...outbox];
      this.sagas = [...sagas];
      this.reservations = [...reservations];
      try {
        return await fn(undefined);
      } catch (error) {
        Object.assign(this, { outbox, sagas, reservations });
        throw error;
      }
    },
  };

  readonly outboxStore: OutboxStore = {
    add: async (deliveries) => {
      const entries = deliveries.map((delivery) => ({
        delivery: throughJson(delivery),
        attempt: 0,
        dueAt: this.now + (delivery.delayMs ?? 0),
      }));
      this.outbox.push(...entries);
    },
    claim: async () => {
      const index = this.outbox.findIndex(({ dueAt }) => dueAt <= this.now);
      const entry = this.outbox[index];
      if (!entry) return null;
      const claimed = { ...entry, attempt: entry.attempt + 1, dueAt: Infinity };
      this.outbox[index] = claimed;
      return { ...claimed.delivery, attempt: claimed.attempt };
    },
    complete: async ({ id }) => {
      const index = this.outbox.findIndex(({ delivery }) => delivery.id === id);
      return index >= 0 && this.outbox.splice(index, 1).length === 1;
    },
    retry: async ({ id }) => {
      this.outbox = this.outbox.map((entry) =>
        entry.delivery.id === id ? { ...entry, dueAt: this.now } : entry,
      );
    },
    abandon: async (_delivery: ClaimedDelivery, reason) => void this.abandoned.push(reason),
  };

  readonly sagaStore: SagaStore = {
    load: async (_saga, id) => {
      if (this.hiddenLoads > 0) {
        this.hiddenLoads -= 1;
        return null;
      }
      return this.sagas.find((record) => record.id === id) ?? null;
    },
    create: async (record) => {
      if (this.sagas.some(({ id }) => id === record.id)) return false;
      this.sagas.push(throughJson(record));
      return true;
    },
    save: async (record) => {
      this.sagas = this.sagas.map((existing) =>
        existing.id === record.id ? throughJson(record) : existing,
      );
    },
  };
}
