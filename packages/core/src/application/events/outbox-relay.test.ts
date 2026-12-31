import { afterEach, describe, expect, it, vi } from "vitest";
import { aggregate } from "../../domain/aggregates/aggregate";
import { event } from "../../domain/events/event";
import { app, type AppOptions } from "../../composition/app";
import { serve } from "../../http/server/node-server";
import { t } from "../../schema/t";
import { command } from "../operations/operation";
import { OperationExecutor } from "../operations/operation-executor";
import type { TransactionPort } from "../transaction";
import type { ClaimedDelivery, OutboxStore } from "./outbox";
import { DeliveryAbandonedError, OutboxRelay } from "./outbox-relay";
import { subscriber } from "../subscribers/subscriber";
import type { SubscriberDelivery } from "../subscribers/subscriber-runner";
import { adapter, writePort } from "../ports/ports";
import { repository } from "../ports/repository";

const PLACED_AT = new Date("2026-01-02T03:04:05.000Z");

const OrderPlaced = event("OrderPlaced", t.object({ orderId: t.string(), placedAt: t.date() }));

const Order = aggregate("Order", {
  state: t.object({ id: t.string() }),
  errors: {},
  actions: {
    place({ state, emit }) {
      emit(OrderPlaced.create({ orderId: state.id, placedAt: PLACED_AT }));
      return state;
    },
  },
});

const OrderRepository = repository(Order);

const orderRepository = adapter(OrderRepository, {
  get: async () => null,
  save: async () => undefined,
});

const OrderShipped = event("OrderShipped", t.object({ orderId: t.string() }));

const Shipment = aggregate("Shipment", {
  state: t.object({ id: t.string() }),
  errors: {},
  actions: {
    ship({ state, emit }) {
      emit(OrderShipped.create({ orderId: state.id }));
      return state;
    },
  },
});

const ShipmentRepository = repository(Shipment);

const shipmentRepository = adapter(ShipmentRepository, {
  get: async () => null,
  save: async () => undefined,
});

const shipOrder = subscriber({
  on: OrderPlaced,
  uses: { shipments: ShipmentRepository },
  async run({ event, uses }) {
    const shipment = Shipment.create({ id: event.payload.orderId });
    shipment.ship();
    await uses.shipments.save(shipment);
  },
});

const placeOrder = command({
  access: "public",
  schema: {
    input: t.object({ id: t.string(), reject: t.optional(t.boolean()) }),
    output: t.object({ id: t.string() }),
    errors: { rejected: t.object({}) },
  },
  uses: { orders: OrderRepository },
  async run({ input, uses, ok, fail }) {
    const order = Order.create({ id: input.id });
    order.place();
    await uses.orders.save(order);
    if (input.reject) return fail.rejected({});
    return ok({ id: input.id });
  },
  examples: [
    {
      name: "rejects",
      input: { id: "ord_1", reject: true },
      given: { orders: { save: undefined } },
      expect: { error: "rejected" },
    },
  ],
});

describe("outbox", () => {
  const cleanups: (() => Promise<void>)[] = [];

  afterEach(async () => {
    for (const cleanUp of cleanups.splice(0)) await cleanUp();
  });

  it("runs a subscriber from the outbox, with the event as it was emitted", async () => {
    const received: unknown[] = [];
    const store = new InMemoryOutbox();
    const receive = subscriber({
      on: OrderPlaced,
      uses: {},
      run: ({ event: { payload } }) => void received.push(payload),
    });
    const { post } = await startApp({ store, subscribers: { "mail.receive": receive } });

    await post({ id: "ord_1" });

    await vi.waitFor(() => expect(received).toEqual([{ orderId: "ord_1", placedAt: PLACED_AT }]));
    await vi.waitFor(() => expect(store.entries).toEqual([]));
  });

  it("runs the subscribers of an event that another subscriber caused", async () => {
    const shippedOrderIds: string[] = [];
    const store = new InMemoryOutbox();
    const notify = subscriber({
      on: OrderShipped,
      uses: {},
      run: ({ event: { payload } }) => void shippedOrderIds.push(payload.orderId),
    });
    const { post } = await startApp({
      store,
      subscribers: { "shipping.ship": shipOrder, "mail.notify": notify },
    });

    await post({ id: "ord_1" });

    await vi.waitFor(() => expect(shippedOrderIds).toEqual(["ord_1"]));
    await vi.waitFor(() => expect(store.entries).toEqual([]));
  });

  it("traces every subscriber in a chain to the request of the command", async () => {
    const requestIds: Record<string, string> = {};
    const Mailer = writePort<{ send(name: string): void }>("Mailer");
    const mailer = adapter(Mailer, ({ requestId }) => ({
      send: (name) => void (requestIds[name] = requestId),
    }));
    const confirm = subscriber({
      on: OrderPlaced,
      uses: { mailer: Mailer },
      run: ({ uses }) => uses.mailer.send("placed"),
    });
    const notify = subscriber({
      on: OrderShipped,
      uses: { mailer: Mailer },
      run: ({ uses }) => uses.mailer.send("shipped"),
    });
    const { post } = await startApp({
      adapters: [mailer],
      subscribers: { "shipping.ship": shipOrder, "mail.confirm": confirm, "mail.notify": notify },
    });

    await post({ id: "ord_1" }, { "x-request-id": "req_7" });

    await vi.waitFor(() => expect(requestIds).toEqual({ placed: "req_7", shipped: "req_7" }));
  });

  it("tells adapters to stop when the lease of a delivery ends", async () => {
    const store = new InMemoryOutbox();
    const reported: unknown[] = [];
    const Printer = writePort<{ print(): Promise<void> }>("Printer");
    const stuckPrinter = adapter(Printer, ({ signal }) => ({
      print: () =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason));
        }),
    }));
    const print = subscriber({
      on: OrderPlaced,
      uses: { printer: Printer },
      run: ({ uses }) => uses.printer.print(),
    });
    await store.add([orderPlacedFor("mail.print")]);

    startRelay({
      store,
      subscribers: { "mail.print": print },
      adapters: [stuckPrinter],
      leaseMs: 5,
      reported,
    });

    await vi.waitFor(() => expect(store.retryDelays).toEqual([1000]));
    expect(String(reported[0])).toMatch(/TimeoutError/);
  });

  it("stores no events of a subscriber that fails after it saved", async () => {
    const store = new InMemoryOutbox();
    const shipAndFail = subscriber({
      on: OrderPlaced,
      uses: { shipments: ShipmentRepository },
      async run(context) {
        await shipOrder.run(context);
        throw new Error("printer is offline");
      },
    });
    const notify = subscriber({ on: OrderShipped, uses: {}, run: () => undefined });
    await store.add([orderPlacedFor("shipping.ship")]);

    startRelay({ store, subscribers: { "shipping.ship": shipAndFail, "mail.notify": notify } });
    await vi.waitFor(() => expect(store.retryDelays).toEqual([1000]));

    expect(store.entries.map(({ delivery }) => delivery.subscriber)).toEqual(["shipping.ship"]);
  });

  it("stores no events of a subscriber when another relay has taken over", async () => {
    const store = new InMemoryOutbox();
    const notify = subscriber({ on: OrderShipped, uses: {}, run: () => undefined });
    store.complete = async () => false;
    await store.add([orderPlacedFor("shipping.ship")]);

    startRelay({ store, subscribers: { "shipping.ship": shipOrder, "mail.notify": notify } });
    await vi.waitFor(() => expect(store.retryDelays).toEqual([1000]));

    expect(store.entries.map(({ delivery }) => delivery.subscriber)).toEqual(["shipping.ship"]);
  });

  it("does not wait for subscribers before it responds", async () => {
    let finishSubscriber = () => {};
    const slow = subscriber({
      on: OrderPlaced,
      uses: {},
      run: () => new Promise<void>((resolve) => (finishSubscriber = resolve)),
    });
    const { post } = await startApp({ subscribers: { "mail.slow": slow } });

    const response = await post({ id: "ord_1" });
    finishSubscriber();

    expect(response.status).toBe(200);
  });

  it("repeats only the subscriber that failed, with the same idempotency key", async () => {
    const calls: string[] = [];
    const keys: string[] = [];
    const working = subscriber({
      on: OrderPlaced,
      uses: {},
      run: () => void calls.push("working"),
    });
    const failingOnce = subscriber({
      on: OrderPlaced,
      uses: {},
      run({ idempotencyKey }) {
        calls.push("failingOnce");
        keys.push(idempotencyKey);
        if (keys.length === 1) throw new Error("mail server is down");
      },
    });
    const { post } = await startApp({
      store: new InMemoryOutbox({ retryImmediately: true }),
      subscribers: { "mail.failingOnce": failingOnce, "mail.working": working },
      outbox: { relay: { pollIntervalMs: 5 } },
    });

    await post({ id: "ord_1" });

    await vi.waitFor(() => expect([...calls].sort()).toEqual(["failingOnce", "failingOnce", "working"]));
    expect(keys[0]).toBe(keys[1]);
  });

  it("stores nothing when the command fails after it saved", async () => {
    const store = new InMemoryOutbox();
    const ignore = subscriber({ on: OrderPlaced, uses: {}, run: () => undefined });
    const { post } = await startApp({
      store,
      subscribers: { "mail.ignore": ignore },
      outbox: { relay: false },
    });

    const response = await post({ id: "ord_1", reject: true });

    expect(response.status).toBe(422);
    expect(store.entries).toEqual([]);
  });

  it("fails the command when the outbox cannot store its events", async () => {
    const store = new InMemoryOutbox();
    store.add = async () => {
      throw new Error("disk full");
    };
    const ignore = subscriber({ on: OrderPlaced, uses: {}, run: () => undefined });
    const { post } = await startApp({ store, subscribers: { "mail.ignore": ignore } });

    const response = await post({ id: "ord_1" });

    expect(response.status).toBe(500);
  });

  it("stores events for a relay in another process when `relay` is false", async () => {
    const store = new InMemoryOutbox();
    const ignore = subscriber({ on: OrderPlaced, uses: {}, run: () => undefined });
    const { post } = await startApp({
      store,
      subscribers: { "mail.ignore": ignore },
      outbox: { relay: false },
    });

    await post({ id: "ord_1" });

    expect(store.entries.map(({ delivery }) => delivery.subscriber)).toEqual(["mail.ignore"]);
  });

  it("waits longer after each failed attempt, up to an hour, and then gives up", async () => {
    const store = new InMemoryOutbox({ retryImmediately: true });
    const reported: unknown[] = [];
    const failing = subscriber({
      on: OrderPlaced,
      uses: {},
      run() {
        throw new Error("mail server is gone");
      },
    });
    await store.add([orderPlacedFor("mail.failing")]);

    startRelay({ store, subscribers: { "mail.failing": failing }, reported });
    await vi.waitFor(() => expect(store.abandoned).toEqual(["Error: mail server is gone"]));

    expect(store.retryDelays.map((delay) => delay / 1000)).toEqual([
      1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 3600, 3600,
    ]);
    expect(reported).toHaveLength(15);
    expect(reported.at(-1)).toBeInstanceOf(DeliveryAbandonedError);
  });

  it("gives up without running the subscriber when the last attempt never finished", async () => {
    const store = new InMemoryOutbox();
    let runs = 0;
    const crashing = subscriber({ on: OrderPlaced, uses: {}, run: () => void (runs += 1) });
    await store.add([orderPlacedFor("mail.crashing")]);
    store.entries[0]!.attempt = 15;

    startRelay({ store, subscribers: { "mail.crashing": crashing } });

    await vi.waitFor(() => expect(store.abandoned).toEqual(["Error: The last attempt did not finish."]));
    expect(runs).toBe(0);
  });

  it("rolls the subscriber back when another relay has taken over", async () => {
    const store = new InMemoryOutbox();
    const reported: unknown[] = [];
    const rolledBack: unknown[] = [];
    const slow = subscriber({ on: OrderPlaced, uses: {}, run: () => undefined });
    store.complete = async () => false;
    await store.add([orderPlacedFor("mail.slow")]);

    startRelay({
      store,
      reported,
      subscribers: { "mail.slow": slow },
      transaction: {
        run: (fn) =>
          fn(undefined).catch((error) => {
            rolledBack.push(error);
            throw error;
          }),
      },
    });

    await vi.waitFor(() => expect(rolledBack).toHaveLength(1));
    expect(String(rolledBack[0])).toMatch(/lease of delivery evt_1 ended/);
  });

  it.each([
    { subscriberName: "mail.renamed", payload: {}, reason: /Subscriber "mail.renamed" does not exist/ },
    { subscriberName: "mail.known", payload: {}, reason: /no longer matches its schema/ },
  ])("retries a delivery that fails with $reason", async ({ subscriberName, payload, reason }) => {
    const store = new InMemoryOutbox();
    const reported: unknown[] = [];
    const known = subscriber({ on: OrderPlaced, uses: {}, run: () => undefined });
    await store.add([
      { id: "evt_1", subscriber: subscriberName, event: { type: "OrderPlaced", payload }, requestId: "req_1" },
    ]);

    startRelay({ store, subscribers: { "mail.known": known }, reported });

    await vi.waitFor(() => expect(store.retryDelays).toEqual([1000]));
    expect(String(reported[0])).toMatch(reason);
  });

  it("carries on after the store failed", async () => {
    const store = new InMemoryOutbox();
    const reported: unknown[] = [];
    let runs = 0;
    const count = subscriber({ on: OrderPlaced, uses: {}, run: () => void (runs += 1) });
    await store.add([orderPlacedFor("mail.count")]);
    const claim = store.claim.bind(store);
    store.claim = async () => {
      store.claim = claim;
      throw new Error("database restarted");
    };

    startRelay({ store, subscribers: { "mail.count": count }, reported, pollIntervalMs: 5 });

    await vi.waitFor(() => expect(runs).toBe(1));
    expect(reported).toEqual([new Error("database restarted")]);
  });

  it("finishes the subscriber that is running before it stops", async () => {
    const store = new InMemoryOutbox();
    let finishSubscriber: (() => void) | undefined;
    const slow = subscriber({
      on: OrderPlaced,
      uses: {},
      run: () => new Promise<void>((resolve) => (finishSubscriber = resolve)),
    });
    await store.add([orderPlacedFor("mail.slow")]);
    const relay = startRelay({ store, subscribers: { "mail.slow": slow } });
    await vi.waitFor(() => expect(finishSubscriber).toBeDefined());

    const stopped = relay.stop();
    finishSubscriber?.();
    await stopped;

    expect(store.entries).toEqual([]);
  });

  it.each([
    { concurrency: undefined, startedAtOnce: ["ord_1"] },
    { concurrency: 2, startedAtOnce: ["ord_1", "ord_2"] },
  ])("runs $startedAtOnce.length at once with concurrency $concurrency", async ({ concurrency, startedAtOnce }) => {
    const store = new InMemoryOutbox();
    const { subscribers, started, finishAll } = createSlowSubscriber();
    await store.add(["ord_1", "ord_2", "ord_3"].map((id) => orderPlacedFor("mail.slow", id)));
    startRelay({ store, subscribers, concurrency });

    await vi.waitFor(() => expect(started).toHaveLength(startedAtOnce.length));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(started).toEqual(startedAtOnce);
    finishAll();
  });

  it("starts the next subscriber as soon as one of several has finished", async () => {
    const store = new InMemoryOutbox();
    const { subscribers, started, finish, finishAll } = createSlowSubscriber();
    await store.add(["ord_1", "ord_2", "ord_3"].map((id) => orderPlacedFor("mail.slow", id)));
    startRelay({ store, subscribers, concurrency: 2 });
    await vi.waitFor(() => expect(started).toHaveLength(2));

    finish("ord_2");

    await vi.waitFor(() => expect(started).toEqual(["ord_1", "ord_2", "ord_3"]));
    expect(store.entries.map(({ delivery }) => delivery.id)).toEqual(["evt_ord_1", "evt_ord_3"]);
    finishAll();
  });

  it("runs what a subscriber caused while another one is still running", async () => {
    const store = new InMemoryOutbox();
    const { subscribers, started, finishAll } = createSlowSubscriber();
    const shippedOrderIds: string[] = [];
    const notify = subscriber({
      on: OrderShipped,
      uses: {},
      run: ({ event: { payload } }) => void shippedOrderIds.push(payload.orderId),
    });
    await store.add([orderPlacedFor("mail.slow", "ord_1"), orderPlacedFor("shipping.ship", "ord_2")]);

    startRelay({
      store,
      subscribers: { ...subscribers, "shipping.ship": shipOrder, "mail.notify": notify },
      concurrency: 3,
      pollIntervalMs: 60_000,
    });

    await vi.waitFor(() => expect(shippedOrderIds).toEqual(["ord_2"]));
    expect(started).toEqual(["ord_1"]);
    finishAll();
  });

  it("finishes every subscriber that is running before it stops", async () => {
    const store = new InMemoryOutbox();
    const { subscribers, started, finishAll } = createSlowSubscriber();
    await store.add(["ord_1", "ord_2"].map((id) => orderPlacedFor("mail.slow", id)));
    const relay = startRelay({ store, subscribers, concurrency: 3 });
    await vi.waitFor(() => expect(started).toHaveLength(2));

    const stopped = relay.stop();
    finishAll();
    await stopped;

    expect(store.entries).toEqual([]);
  });

  it("lets tracing wrap every attempt at a delivery", async () => {
    const store = new InMemoryOutbox({ retryImmediately: true });
    const attempts: unknown[] = [];
    let runs = 0;
    const flaky = subscriber({
      on: OrderPlaced,
      uses: {},
      run() {
        runs += 1;
        if (runs === 1) throw new Error("mail server is down");
      },
    });
    await store.add([orderPlacedFor("mail.flaky")]);

    startRelay({
      store,
      subscribers: { "mail.flaky": flaky },
      tracing: async ({ attempt, ...activity }, run) => {
        const { outcome, thrown } = await run();
        attempts.push({ attempt, activity, outcome, thrown });
      },
    });

    const activity = {
      kind: "subscriber",
      name: "mail.flaky",
      requestId: "req_1",
      event: "OrderPlaced",
    };
    await vi.waitFor(() =>
      expect(attempts).toEqual([
        { attempt: 1, activity, outcome: "internal", thrown: new Error("mail server is down") },
        { attempt: 2, activity, outcome: "ok", thrown: undefined },
      ]),
    );
  });

  it("writes errors to stderr without onError", async () => {
    const written = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const store = new InMemoryOutbox();
    const failing = subscriber({
      on: OrderPlaced,
      uses: {},
      run() {
        throw new Error("mail server is down");
      },
    });
    await store.add([orderPlacedFor("mail.failing")]);

    startRelay({ store, subscribers: { "mail.failing": failing }, onError: undefined });

    await vi.waitFor(() => expect(written).toHaveBeenCalled());
    expect(written.mock.calls).toEqual([
      ["[fuchsia] mail.failing failed (request req_1):", new Error("mail server is down")],
    ]);
    written.mockRestore();
  });

  it("does not record events without a transaction", () => {
    const eventRecorder = { record: async () => undefined };

    expect(() => new OperationExecutor({ operations: {}, eventRecorder })).toThrow(
      /requires a transaction/,
    );
  });

  it("rejects a setting that is not a positive integer", () => {
    expect(
      () =>
        new OutboxRelay({
          subscribers: {},
          store: new InMemoryOutbox(),
          transaction: directTransaction,
          maxAttempts: 0,
        }),
    ).toThrow(/maxAttempts must be a positive integer/);
  });

  const directTransaction: TransactionPort = { run: (fn) => fn(undefined) };

  type Subscribers = NonNullable<Exclude<AppOptions["contexts"], URL>["subscribers"]>;

  function orderPlacedFor(subscriberName: string, orderId?: string): SubscriberDelivery {
    const event = OrderPlaced.create({ orderId: orderId ?? "ord_1", placedAt: PLACED_AT });
    const id = orderId === undefined ? "evt_1" : `evt_${orderId}`;
    return { id, subscriber: subscriberName, event, requestId: "req_1" };
  }

  /** `mail.slow` runs until it is told to finish. */
  function createSlowSubscriber() {
    const started: string[] = [];
    const finishers = new Map<string, () => void>();
    let isFinishingAll = false;
    const slow = subscriber({
      on: OrderPlaced,
      uses: {},
      run({ event: { payload } }) {
        started.push(payload.orderId);
        if (isFinishingAll) return;
        return new Promise<void>((resolve) => finishers.set(payload.orderId, resolve));
      },
    });
    return {
      subscribers: { "mail.slow": slow },
      started,
      finish: (orderId: string) => finishers.get(orderId)?.(),
      finishAll() {
        isFinishingAll = true;
        finishers.forEach((finish) => finish());
      },
    };
  }

  function startRelay({
    reported = [],
    ...options
  }: {
    readonly store: OutboxStore;
    readonly subscribers: Subscribers;
    readonly reported?: unknown[];
    readonly transaction?: TransactionPort;
    readonly pollIntervalMs?: number;
    readonly leaseMs?: number;
    readonly concurrency?: number;
    readonly tracing?: AppOptions["tracing"];
    readonly onError?: undefined;
    readonly adapters?: AppOptions["adapters"];
  }): OutboxRelay {
    const relay = new OutboxRelay({
      adapters: [shipmentRepository],
      transaction: directTransaction,
      onError: (error) => reported.push(error),
      ...options,
    });
    relay.start();
    cleanups.push(() => relay.stop());
    return relay;
  }

  async function startApp({
    store = new InMemoryOutbox(),
    subscribers,
    outbox,
    adapters = [],
  }: {
    readonly store?: OutboxStore;
    readonly subscribers: Subscribers;
    readonly outbox?: Omit<NonNullable<AppOptions["outbox"]>, "store">;
    readonly adapters?: NonNullable<AppOptions["adapters"]>;
  }) {
    const server = await serve(app({
      contexts: { operations: { "orders.placeOrder": placeOrder }, subscribers },
      adapters: [orderRepository, shipmentRepository, ...adapters],
      transaction: directTransaction,
      outbox: { store, ...outbox },
    }), { port: 0 });
    cleanups.push(() => server.close());
    const post = (input: object, headers: Record<string, string> = {}) =>
      fetch(`${server.url}/rpc/orders.placeOrder`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(input),
      });
    return { post };
  }
});

interface Entry {
  readonly delivery: SubscriberDelivery;
  attempt: number;
  due: boolean;
}

class InMemoryOutbox implements OutboxStore {
  readonly entries: Entry[] = [];
  readonly retryDelays: number[] = [];
  readonly abandoned: string[] = [];
  private readonly retryImmediately: boolean;

  constructor({ retryImmediately = false } = {}) {
    this.retryImmediately = retryImmediately;
  }

  async add(deliveries: readonly SubscriberDelivery[]): Promise<void> {
    for (const delivery of JSON.parse(JSON.stringify(deliveries)) as SubscriberDelivery[]) {
      this.entries.push({ delivery, attempt: 0, due: true });
    }
  }

  async claim(): Promise<ClaimedDelivery | null> {
    const entry = this.entries.find(({ due }) => due);
    if (!entry) return null;
    entry.due = false;
    entry.attempt += 1;
    return { ...entry.delivery, attempt: entry.attempt };
  }

  async complete({ id }: ClaimedDelivery): Promise<boolean> {
    const index = this.entries.findIndex(({ delivery }) => delivery.id === id);
    return this.entries.splice(index, 1).length === 1;
  }

  async retry({ id }: ClaimedDelivery, delayMs: number): Promise<void> {
    this.retryDelays.push(delayMs);
    const entry = this.entries.find(({ delivery }) => delivery.id === id);
    if (entry) entry.due = this.retryImmediately;
  }

  async abandon(_delivery: ClaimedDelivery, reason: string): Promise<void> {
    this.abandoned.push(reason);
  }
}
