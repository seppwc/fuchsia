import { afterEach, describe, expect, it, vi } from "vitest";
import { aggregate } from "../../domain/aggregates/aggregate";
import { event } from "../../domain/events/event";
import { serve } from "../../http/server/node-server";
import type { ServeOptions } from "../../http/server/serve-options";
import { t } from "../../schema/t";
import { command } from "../operations/operation";
import { OperationExecutor } from "../operations/operation-executor";
import type { TransactionPort } from "../transaction";
import type { ClaimedDelivery, OutboxStore } from "./outbox";
import { DeliveryAbandonedError, OutboxRelay } from "./outbox-relay";
import { policy } from "../policies/policy";
import type { PolicyDelivery } from "../policies/policy-runner";
import { adapter } from "../ports/ports";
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

const placeOrder = command({
  access: "public",
  input: t.object({ id: t.string(), reject: t.optional(t.boolean()) }),
  output: t.object({ id: t.string() }),
  errors: { rejected: t.object({}) },
  uses: { orders: OrderRepository },
  async run({ input, uses, ok, fail }) {
    const placed = Order.place(Order.create({ id: input.id }));
    if (!placed.ok) throw new Error("Unexpected failure");
    await uses.orders.save(placed.value);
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

  it("runs a policy from the outbox, with the event as it was emitted", async () => {
    const received: unknown[] = [];
    const store = new InMemoryOutbox();
    const receive = policy({
      on: OrderPlaced,
      uses: {},
      run: ({ event: { payload } }) => void received.push(payload),
    });
    const { post } = await startApp({ store, policies: { "mail.receive": receive } });

    await post({ id: "ord_1" });

    await vi.waitFor(() => expect(received).toEqual([{ orderId: "ord_1", placedAt: PLACED_AT }]));
    await vi.waitFor(() => expect(store.entries).toEqual([]));
  });

  it("does not wait for policies before it responds", async () => {
    let finishPolicy = () => {};
    const slow = policy({
      on: OrderPlaced,
      uses: {},
      run: () => new Promise<void>((resolve) => (finishPolicy = resolve)),
    });
    const { post } = await startApp({ policies: { "mail.slow": slow } });

    const response = await post({ id: "ord_1" });
    finishPolicy();

    expect(response.status).toBe(200);
  });

  it("repeats only the policy that failed, with the same idempotency key", async () => {
    const calls: string[] = [];
    const keys: string[] = [];
    const working = policy({
      on: OrderPlaced,
      uses: {},
      run: () => void calls.push("working"),
    });
    const failingOnce = policy({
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
      policies: { "mail.failingOnce": failingOnce, "mail.working": working },
      outbox: { relay: { pollIntervalMs: 5 } },
    });

    await post({ id: "ord_1" });

    await vi.waitFor(() => expect([...calls].sort()).toEqual(["failingOnce", "failingOnce", "working"]));
    expect(keys[0]).toBe(keys[1]);
  });

  it("stores nothing when the command fails after it saved", async () => {
    const store = new InMemoryOutbox();
    const ignore = policy({ on: OrderPlaced, uses: {}, run: () => undefined });
    const { post } = await startApp({
      store,
      policies: { "mail.ignore": ignore },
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
    const ignore = policy({ on: OrderPlaced, uses: {}, run: () => undefined });
    const { post } = await startApp({ store, policies: { "mail.ignore": ignore } });

    const response = await post({ id: "ord_1" });

    expect(response.status).toBe(500);
  });

  it("stores events for a relay in another process when `relay` is false", async () => {
    const store = new InMemoryOutbox();
    const ignore = policy({ on: OrderPlaced, uses: {}, run: () => undefined });
    const { post } = await startApp({
      store,
      policies: { "mail.ignore": ignore },
      outbox: { relay: false },
    });

    await post({ id: "ord_1" });

    expect(store.entries.map(({ delivery }) => delivery.policy)).toEqual(["mail.ignore"]);
  });

  it("waits longer after each failed attempt, up to an hour, and then gives up", async () => {
    const store = new InMemoryOutbox({ retryImmediately: true });
    const reported: unknown[] = [];
    const failing = policy({
      on: OrderPlaced,
      uses: {},
      run() {
        throw new Error("mail server is gone");
      },
    });
    await store.add([orderPlacedFor("mail.failing")]);

    startRelay({ store, policies: { "mail.failing": failing }, reported });
    await vi.waitFor(() => expect(store.abandoned).toEqual(["Error: mail server is gone"]));

    expect(store.retryDelays.map((delay) => delay / 1000)).toEqual([
      1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 3600, 3600,
    ]);
    expect(reported).toHaveLength(15);
    expect(reported.at(-1)).toBeInstanceOf(DeliveryAbandonedError);
  });

  it("gives up without running the policy when the last attempt never finished", async () => {
    const store = new InMemoryOutbox();
    let runs = 0;
    const crashing = policy({ on: OrderPlaced, uses: {}, run: () => void (runs += 1) });
    await store.add([orderPlacedFor("mail.crashing")]);
    store.entries[0]!.attempt = 15;

    startRelay({ store, policies: { "mail.crashing": crashing } });

    await vi.waitFor(() => expect(store.abandoned).toEqual(["Error: The last attempt did not finish."]));
    expect(runs).toBe(0);
  });

  it("rolls the policy back when another relay has taken over", async () => {
    const store = new InMemoryOutbox();
    const reported: unknown[] = [];
    const rolledBack: unknown[] = [];
    const slow = policy({ on: OrderPlaced, uses: {}, run: () => undefined });
    store.complete = async () => false;
    await store.add([orderPlacedFor("mail.slow")]);

    startRelay({
      store,
      reported,
      policies: { "mail.slow": slow },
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
    { policyName: "mail.renamed", payload: {}, reason: /Policy "mail.renamed" does not exist/ },
    { policyName: "mail.known", payload: {}, reason: /no longer matches its schema/ },
  ])("retries a delivery that fails with $reason", async ({ policyName, payload, reason }) => {
    const store = new InMemoryOutbox();
    const reported: unknown[] = [];
    const known = policy({ on: OrderPlaced, uses: {}, run: () => undefined });
    await store.add([
      { id: "evt_1", policy: policyName, event: { type: "OrderPlaced", payload } },
    ]);

    startRelay({ store, policies: { "mail.known": known }, reported });

    await vi.waitFor(() => expect(store.retryDelays).toEqual([1000]));
    expect(String(reported[0])).toMatch(reason);
  });

  it("carries on after the store failed", async () => {
    const store = new InMemoryOutbox();
    const reported: unknown[] = [];
    let runs = 0;
    const count = policy({ on: OrderPlaced, uses: {}, run: () => void (runs += 1) });
    await store.add([orderPlacedFor("mail.count")]);
    const claim = store.claim.bind(store);
    store.claim = async () => {
      store.claim = claim;
      throw new Error("database restarted");
    };

    startRelay({ store, policies: { "mail.count": count }, reported, pollIntervalMs: 5 });

    await vi.waitFor(() => expect(runs).toBe(1));
    expect(reported).toEqual([new Error("database restarted")]);
  });

  it("finishes the policy that is running before it stops", async () => {
    const store = new InMemoryOutbox();
    let finishPolicy: (() => void) | undefined;
    const slow = policy({
      on: OrderPlaced,
      uses: {},
      run: () => new Promise<void>((resolve) => (finishPolicy = resolve)),
    });
    await store.add([orderPlacedFor("mail.slow")]);
    const relay = startRelay({ store, policies: { "mail.slow": slow } });
    await vi.waitFor(() => expect(finishPolicy).toBeDefined());

    const stopped = relay.stop();
    finishPolicy?.();
    await stopped;

    expect(store.entries).toEqual([]);
  });

  it.each([
    { options: { transaction: undefined }, message: /outbox requires a transaction/ },
    {
      options: { eventDispatcher: { dispatch: () => undefined } },
      message: /either outbox or eventDispatcher/,
    },
  ])("rejects serve() options with $message", async ({ options, message }) => {
    const server = serve({
      port: 0,
      contexts: {},
      transaction: directTransaction,
      outbox: { store: new InMemoryOutbox() },
      ...options,
    });

    await expect(server).rejects.toThrow(message);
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
          policies: {},
          store: new InMemoryOutbox(),
          transaction: directTransaction,
          maxAttempts: 0,
        }),
    ).toThrow(/maxAttempts must be a positive integer/);
  });

  const directTransaction: TransactionPort = { run: (fn) => fn(undefined) };

  type Policies = NonNullable<Exclude<ServeOptions["contexts"], string>["policies"]>;

  function orderPlacedFor(policyName: string): PolicyDelivery {
    const payload = { orderId: "ord_1", placedAt: PLACED_AT };
    return { id: "evt_1", policy: policyName, event: OrderPlaced.create(payload) };
  }

  function startRelay({
    reported = [],
    ...options
  }: {
    readonly store: OutboxStore;
    readonly policies: Policies;
    readonly reported?: unknown[];
    readonly transaction?: TransactionPort;
    readonly pollIntervalMs?: number;
  }): OutboxRelay {
    const relay = new OutboxRelay({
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
    policies,
    outbox,
  }: {
    readonly store?: OutboxStore;
    readonly policies: Policies;
    readonly outbox?: Omit<NonNullable<ServeOptions["outbox"]>, "store">;
  }) {
    const server = await serve({
      port: 0,
      contexts: { operations: { "orders.placeOrder": placeOrder }, policies },
      adapters: [orderRepository],
      transaction: directTransaction,
      outbox: { store, ...outbox },
    });
    cleanups.push(() => server.close());
    const post = (input: object) =>
      fetch(`${server.url}/rpc/orders.placeOrder`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
    return { post };
  }
});

interface Entry {
  readonly delivery: PolicyDelivery;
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

  async add(deliveries: readonly PolicyDelivery[]): Promise<void> {
    for (const delivery of JSON.parse(JSON.stringify(deliveries)) as PolicyDelivery[]) {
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
