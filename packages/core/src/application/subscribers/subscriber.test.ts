import { describe, expect, expectTypeOf, it } from "vitest";
import { aggregate } from "../../domain/aggregates/aggregate";
import { event, type DomainEvent } from "../../domain/events/event";
import { app } from "../../composition/app";
import { serve } from "../../http/server/node-server";
import { t } from "../../schema/t";
import { command } from "../operations/operation";
import { OperationExecutor } from "../operations/operation-executor";
import type { TransactionPort } from "../transaction";
import { subscriber } from "./subscriber";
import { SubscriberDispatcher } from "./subscriber-dispatcher";
import { adapter, writePort } from "../ports/ports";
import { repository } from "../ports/repository";

const OrderPlaced = event(
  "OrderPlaced",
  t.object({
    orderId: t.string(),
    email: t.string(),
  }),
);

const OrderCancelled = event(
  "OrderCancelled",
  t.object({
    orderId: t.string(),
  }),
);

const Order = aggregate("Order", {
  state: t.object({
    id: t.string(),
    email: t.string(),
    status: t.enum(["pending", "placed"] as const),
  }),
  errors: {},
  actions: {
    place({ state, emit }) {
      emit(OrderPlaced.create({ orderId: state.id, email: state.email }));
      return { ...state, status: "placed" as const };
    },
  },
});

const OrderRepository = repository(Order);
const Mailer = writePort<{ sendConfirmation(to: string, orderId: string): Promise<void> }>("Mailer");

describe("subscriber and SubscriberDispatcher", () => {
  it("types event payload from subscriber({ on }) in run()", () => {
    const typedSubscriber = subscriber({
      on: OrderPlaced,
      uses: { mailer: Mailer },
      async run({ event: domainEvent }) {
        expectTypeOf(domainEvent).toEqualTypeOf<
          DomainEvent<"OrderPlaced", Readonly<{ orderId: string; email: string }>>
        >();
      },
    });

    expect(typedSubscriber.kind).toBe("subscriber");
  });

  it("dispatches committed events to matching subscribers after tx commit", async () => {
    const timeline: string[] = [];
    const sentEmails: Array<{ to: string; orderId: string }> = [];
    let txCommitted = false;

    const sendOrderEmail = subscriber({
      on: OrderPlaced,
      uses: { mailer: Mailer },
      async run({ event: domainEvent, uses }) {
        timeline.push(`subscriber:${txCommitted ? "after-commit" : "before-commit"}`);
        await uses.mailer.sendConfirmation(domainEvent.payload.email, domainEvent.payload.orderId);
      },
    });

    const handleCancel = subscriber({
      on: OrderCancelled,
      uses: {},
      async run() {
        timeline.push("cancelled-subscriber");
      },
    });

    const placeOrder = createPlaceOrderCommand(() => {
      timeline.push("command-saved");
    });

    const transaction: TransactionPort = {
      async run(fn) {
        txCommitted = false;
        const result = await fn({ id: "tx_1" });
        txCommitted = true;
        timeline.push("tx-committed");
        return result;
      },
    };

    const adapters = [
      adapter(OrderRepository, {
        async get() {
          return null;
        },
        async save() {
          return undefined;
        },
      }),
      adapter(Mailer, {
        async sendConfirmation(to, orderId) {
          sentEmails.push({ to, orderId });
        },
      }),
    ];

    const dispatcher = new SubscriberDispatcher({
      subscribers: { "mail.sendOrderEmail": sendOrderEmail, "mail.handleCancel": handleCancel },
      adapters,
    });

    const executor = new OperationExecutor({
      operations: { "orders.placeOrder": placeOrder },
      adapters,
      transaction,
      eventDispatcher: dispatcher,
    });

    const outcome = await executor.execute({
      name: "orders.placeOrder",
      input: { id: "ord_1", email: "ada@example.com" },
    });

    expect(outcome).toEqual({ ok: true, data: { id: "ord_1" } });
    expect(timeline).toEqual(["command-saved", "tx-committed", "subscriber:after-commit"]);
    expect(sentEmails).toEqual([{ to: "ada@example.com", orderId: "ord_1" }]);
  });

  it("does not dispatch events when transaction rolls back", async () => {
    const dispatched: DomainEvent[] = [];

    const onOrderPlaced = subscriber({
      on: OrderPlaced,
      uses: {},
      async run({ event: domainEvent }) {
        dispatched.push(domainEvent);
      },
    });

    const placeOrderWithConflict = createPlaceOrderCommand();

    const adapters = [
      adapter(OrderRepository, {
        async get() {
          return null;
        },
        async save() {
          return { ok: false, error: "conflict" as const };
        },
      }),
    ];

    const dispatcher = new SubscriberDispatcher({
      subscribers: { "mail.onOrderPlaced": onOrderPlaced },
      adapters,
    });

    const executor = new OperationExecutor({
      operations: { "orders.placeOrder": placeOrderWithConflict },
      adapters,
      transaction: {
        async run(fn) {
          return await fn({ id: "tx_rollback" });
        },
      },
      eventDispatcher: dispatcher,
    });

    const outcome = await executor.execute({
      name: "orders.placeOrder",
      input: { id: "ord_2", email: "ada@example.com" },
    });

    expect(outcome).toEqual({ ok: false, error: "conflict" });
    expect(dispatched).toEqual([]);
  });

  it("keeps the committed result when the event dispatcher throws", async () => {
    const reportedErrors: unknown[] = [];
    const dispatchError = new Error("queue unavailable");
    const executor = new OperationExecutor({
      operations: { "orders.placeOrder": createPlaceOrderCommand() },
      adapters: [adapter(OrderRepository, { get: async () => null, save: async () => undefined })],
      eventDispatcher: {
        dispatch: () => {
          throw dispatchError;
        },
      },
      onError: (error) => reportedErrors.push(error),
    });

    const outcome = await executor.execute({
      name: "orders.placeOrder",
      input: { id: "ord_1", email: "ada@example.com" },
    });

    expect(outcome).toEqual({ ok: true, data: { id: "ord_1" } });
    expect(reportedErrors).toEqual([dispatchError]);
  });

  it("isolates subscriber errors from HTTP response", async () => {
    const reportedErrors: unknown[] = [];
    const secondSubscriberEvents: string[] = [];

    const failingSubscriber = subscriber({
      on: OrderPlaced,
      uses: {},
      async run() {
        throw new Error("downstream webhook timed out");
      },
    });

    const succeedingSubscriber = subscriber({
      on: OrderPlaced,
      uses: {},
      async run({ event: domainEvent }) {
        secondSubscriberEvents.push(domainEvent.payload.orderId);
      },
    });

    const placeOrder = createPlaceOrderCommand();

    const server = await serve(app({
      contexts: {
        operations: { "orders.placeOrder": placeOrder },
        subscribers: { "mail.failing": failingSubscriber, "mail.succeeding": succeedingSubscriber },
      },
      adapters: [
        adapter(OrderRepository, {
          async get() {
            return null;
          },
          async save() {
            return undefined;
          },
        }),
      ],
      onError(error) {
        reportedErrors.push(error);
      },
    }), { port: 0 });

    try {
      const response = await fetch(`${server.url}/rpc/orders.placeOrder`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "ord_3", email: "ada@example.com" }),
      });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, data: { id: "ord_3" } });
      expect(secondSubscriberEvents).toEqual(["ord_3"]);
      expect(reportedErrors).toHaveLength(1);
      expect((reportedErrors[0] as Error).message).toBe("downstream webhook timed out");
    } finally {
      await server.close();
    }
  });

  it("binds RepositoryPort via UnitOfWork with tx, drains events, and isolates conflicts via onError", async () => {
    const Analytics = aggregate("Analytics", {
      state: t.object({ id: t.string(), count: t.int() }),
      errors: {},
      actions: {
        record({ state, emit }) {
          emit(OrderCancelled.create({ orderId: state.id }));
          return { ...state, count: state.count + 1 };
        },
      },
    });
    const AnalyticsRepo = repository(Analytics);
    const receivedTxs: unknown[] = [];
    const savedEvents: DomainEvent[][] = [];
    const reportedErrors: unknown[] = [];

    const recordOnPlace = subscriber({
      on: OrderPlaced,
      uses: { analytics: AnalyticsRepo },
      async run({ event: domainEvent, uses }) {
        const current = Analytics.create({ id: domainEvent.payload.orderId, count: 0 });
        const updated = current.record();
        if (!updated.ok) {
          throw new Error("Unexpected failure");
        }
        await uses.analytics.save(current);
      },
    });

    const dispatcher = new SubscriberDispatcher({
      subscribers: { "analytics.recordOnPlace": recordOnPlace },
      transaction: {
        async run(fn) {
          return await fn({ txId: "subscriber_tx_1" });
        },
      },
      adapters: [
        adapter(AnalyticsRepo, ({ tx }) => ({
          async get() {
            return null;
          },
          async save(_agg, events) {
            receivedTxs.push(tx);
            savedEvents.push([...events]);
            if (receivedTxs.length === 2) {
              return { ok: false, error: "conflict" as const };
            }
            return undefined;
          },
        })),
      ],
      onError(error) {
        reportedErrors.push(error);
      },
    });

    await dispatcher.dispatch([
      OrderPlaced.create({ orderId: "ord_1", email: "a@example.com" }),
      OrderPlaced.create({ orderId: "ord_2", email: "b@example.com" }),
    ], "req_1");

    expect(receivedTxs).toEqual([{ txId: "subscriber_tx_1" }, { txId: "subscriber_tx_1" }]);
    expect(savedEvents).toEqual([
      [{ type: "OrderCancelled", payload: { orderId: "ord_1" } }],
      [{ type: "OrderCancelled", payload: { orderId: "ord_2" } }],
    ]);
    expect(reportedErrors).toHaveLength(1);
    expect((reportedErrors[0] as Error).message).toMatch(/conflict/i);
  });

  it("does not dispatch events when a command saves and then returns fail()", async () => {
    const dispatched: DomainEvent[] = [];
    const onOrderPlaced = subscriber({
      on: OrderPlaced,
      uses: {},
      async run({ event: domainEvent }) {
        dispatched.push(domainEvent);
      },
    });

    const saveThenFail = command({
      access: "public",
      schema: {
        input: t.object({ id: t.string(), email: t.string() }),
        output: t.object({ id: t.string() }),
        errors: { rejected: t.object({ id: t.string() }) },
      },
      uses: { orders: OrderRepository },
      async run({ input, uses, fail }) {
        const order = Order.create({ id: input.id, email: input.email, status: "pending" });
        const placed = order.place();
        if (!placed.ok) {
          throw new Error("Unexpected failure");
        }
        await uses.orders.save(order);
        return fail.rejected({ id: input.id });
      },
      examples: [
        {
          name: "fails after save",
          input: { id: "ord_1", email: "ada@example.com" },
          given: { orders: { save: undefined } },
          expect: { error: "rejected", data: { id: "ord_1" } },
        },
      ],
    });

    const adapters = [
      adapter(OrderRepository, {
        async get() {
          return null;
        },
        async save() {
          return undefined;
        },
      }),
    ];

    const dispatcher = new SubscriberDispatcher({
      subscribers: { "mail.onOrderPlaced": onOrderPlaced },
      adapters,
    });

    const executor = new OperationExecutor({
      operations: { "orders.saveThenFail": saveThenFail },
      adapters,
      eventDispatcher: dispatcher,
    });

    const outcome = await executor.execute({
      name: "orders.saveThenFail",
      input: { id: "ord_1", email: "ada@example.com" },
    });

    expect(outcome).toEqual({ ok: false, error: "rejected", data: { id: "ord_1" } });
    expect(dispatched).toEqual([]);
  });

  it.each([
    {
      label: "throws when subscriber() is missing a valid event() definition",
      config: { on: {}, run: () => {} },
      pattern: /event\(\)/i,
    },
    {
      label: "throws when subscriber() is missing a run() function",
      config: { on: OrderPlaced, run: "not-a-fn" },
      pattern: /run\(\)/i,
    },
    {
      label: "throws when subscriber() uses contains a non-port",
      config: { on: OrderPlaced, uses: { mailer: {} }, run: () => {} },
      pattern: /must be a port/i,
    },
  ])("$label", ({ config, pattern }) => {
    expect(() => subscriber(config as never)).toThrow(pattern);
  });

  it("throws when SubscriberDispatcher is missing an adapter for a subscriber port", () => {
    const sendOrderEmail = subscriber({
      on: OrderPlaced,
      uses: { mailer: Mailer },
      async run() {},
    });

    expect(
      () => new SubscriberDispatcher({ subscribers: { "mail.sendOrderEmail": sendOrderEmail }, adapters: [] }),
    ).toThrow(/Mailer/i);
  });

  function createPlaceOrderCommand(onSaved?: () => void) {
    return command({
      access: "public",
      schema: {
        input: t.object({ id: t.string(), email: t.string() }),
        output: t.object({ id: t.string() }),
        errors: {},
      },
      uses: { orders: OrderRepository },
      async run({ input, uses, ok }) {
        const order = Order.create({ id: input.id, email: input.email, status: "pending" });
        const placed = order.place();
        if (!placed.ok) {
          throw new Error("Unexpected failure");
        }
        await uses.orders.save(order);
        onSaved?.();
        return ok({ id: input.id });
      },
      examples: [
        {
          name: "places order",
          input: { id: "ord_1", email: "ada@example.com" },
          given: { orders: { save: undefined } },
          expect: { output: { id: "ord_1" } },
        },
      ],
    });
  }
});
