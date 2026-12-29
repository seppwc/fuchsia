import { describe, expect, expectTypeOf, it } from "vitest";
import { aggregate } from "../../domain/aggregates/aggregate";
import { event, type DomainEvent } from "../../domain/events/event";
import { app } from "../../composition/app";
import { serve } from "../../http/server/node-server";
import { t, type Id } from "../../schema/t";
import { runExamples } from "../../testing/run-examples";
import { command, query } from "../operations/operation";
import { OperationExecutor } from "../operations/operation-executor";
import type { TransactionPort } from "../transaction";
import { adapter, type InferPortMethods, type WritePort } from "./ports";
import { isRepository, repository } from "./repository";
import { UnitOfWork } from "../unit-of-work";

const OrderPlaced = event("OrderPlaced", t.object({ orderId: t.string() }));

const Order = aggregate("Order", {
  state: t.object({
    id: t.string(),
    customerEmail: t.string(),
    status: t.enum(["pending", "placed"] as const),
  }),
  errors: {
    alreadyPlaced: t.object({ id: t.string() }),
  },
  actions: {
    place({ state, fail, emit }) {
      if (state.status === "placed") {
        return fail.alreadyPlaced({ id: state.id });
      }
      emit(OrderPlaced.create({ orderId: state.id }));
      return { ...state, status: "placed" as const };
    },
  },
});

type OrderState = {
  id: string;
  customerEmail: string;
  status: "pending" | "placed";
};

describe("repository and UnitOfWork", () => {
  it("narrows a repository via .pick()", () => {
    const OrderRepository = repository(Order);
    const NarrowedOrderRepository = OrderRepository.pick("get");

    expect(isRepository(NarrowedOrderRepository)).toBe(true);
    expect(NarrowedOrderRepository.token).toBe(OrderRepository.token);
    expect(NarrowedOrderRepository.allowedMethods).toEqual(["get"]);
    expectTypeOf(OrderRepository).toMatchTypeOf<WritePort<unknown>>();
  });

  it("types get() with the ID of the aggregate", () => {
    const Invoice = aggregate("Invoice", {
      state: t.object({ id: t.id("invoice") }),
      errors: {},
      actions: {},
    });

    const Invoices = repository(Invoice);

    expectTypeOf<InferPortMethods<typeof Invoices>["get"]>()
      .parameter(0)
      .toEqualTypeOf<Id<"invoice">>();
  });

  it("rejects repository and narrowed repository on query() at compile time and runtime", () => {
    const OrderRepository = repository(Order);
    const NarrowedOrderRepository = OrderRepository.pick("get");

    expect(() =>
      query({
        access: "public",
        schema: {
          input: t.object({}),
          output: t.object({}),
          errors: {},
        },
        // @ts-expect-error repository is a write port and must be rejected on query
        uses: { orders: OrderRepository },
        async run({ ok }) {
          return ok({});
        },
        examples: [{ name: "rejected", input: {}, expect: { output: {} } }],
      }),
    ).toThrow(/readPort/);

    expect(() =>
      query({
        access: "public",
        schema: {
          input: t.object({}),
          output: t.object({}),
          errors: {},
        },
        // @ts-expect-error narrowed repository is still a write port and must be rejected on query
        uses: { orders: NarrowedOrderRepository },
        async run({ ok }) {
          return ok({});
        },
        examples: [{ name: "rejected", input: {}, expect: { output: {} } }],
      }),
    ).toThrow(/readPort/);
  });

  it("validates repository.pick() arguments against empty or unexposed methods", () => {
    const OrderRepository = repository(Order);
    const NarrowedOrderRepository = OrderRepository.pick("get");

    expect(() => OrderRepository.pick()).toThrow(/at least one method/i);
    expect(() => NarrowedOrderRepository.pick("save" as never)).toThrow(/not available/i);
  });

  it("passes the transaction to a repository adapter without AsyncLocalStorage", async () => {
    const OrderRepository = repository(Order);
    const txToken = { txId: "tx_123" };
    let receivedTx: unknown;
    let savedOrderId: string | undefined;

    const placeOrder = createPlaceOrderCommand(OrderRepository);
    const transaction: TransactionPort = {
      async run(fn) {
        return fn(txToken);
      },
    };

    const executor = new OperationExecutor({
      operations: { "ordering.placeOrder": placeOrder },
      adapters: [
        adapter(OrderRepository, ({ tx }) => ({
          async get() {
            return null;
          },
          async save(agg) {
            receivedTx = tx;
            savedOrderId = agg.state.id;
          },
        })),
      ],
      transaction,
    });

    const outcome = await executor.execute({
      name: "ordering.placeOrder",
      input: { id: "ord_1", customerEmail: "a@example.com" },
    });

    expect(outcome).toEqual({ ok: true, data: { id: "ord_1" } });
    expect(receivedTx).toBe(txToken);
    expect(savedOrderId).toBe("ord_1");
  });

  it("maps repository conflict result to HTTP 409 conflict and leaves neither state nor events committed", async () => {
    const OrderRepository = repository(Order);
    const committedState = new Map<string, OrderState>();
    const committedEvents: DomainEvent[] = [];
    let rolledBack = false;
    const placeOrder = createPlaceOrderCommand(OrderRepository);

    interface FakeTx {
      stagedState: Map<string, OrderState>;
      stagedEvents: DomainEvent[];
    }

    const transaction: TransactionPort = {
      async run(fn) {
        const tx: FakeTx = {
          stagedState: new Map(),
          stagedEvents: [],
        };
        try {
          const result = await fn(tx);
          for (const [id, state] of tx.stagedState) {
            committedState.set(id, state);
          }
          committedEvents.push(...tx.stagedEvents);
          return result;
        } catch (error) {
          rolledBack = true;
          throw error;
        }
      },
    };

    const server = await serve(app({
      contexts: { operations: { "ordering.placeOrder": placeOrder } },
      adapters: [
        adapter(OrderRepository, ({ tx }) => ({
          async get() {
            return null;
          },
          async save(agg, events) {
            const fakeTx = tx as FakeTx;
            fakeTx.stagedState.set(agg.state.id, agg.state);
            fakeTx.stagedEvents.push(...events);
            return { ok: false, error: "conflict" };
          },
        })),
      ],
      transaction,
    }), { port: 0 });

    try {
      const response = await fetch(`${server.url}/rpc/ordering.placeOrder`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "ord_1", customerEmail: "a@example.com" }),
      });
      const body = await response.json();

      expect(response.status).toBe(409);
      expect(body).toEqual({ ok: false, error: "conflict" });
      expect(rolledBack).toBe(true);
      expect(committedState.size).toBe(0);
      expect(committedEvents).toEqual([]);
    } finally {
      await server.close();
    }
  });

  it("runs examples expecting conflict on repository.save", async () => {
    const OrderRepository = repository(Order);
    const placeOrder = createPlaceOrderCommand(OrderRepository);

    const exampleResult = await runExamples({ "ordering.placeOrder": placeOrder });

    expect(exampleResult.ok).toBe(true);
    expect(exampleResult.passed).toBe(1);
  });

  it("drains pending aggregate events on save and discards them if tx rolls back", async () => {
    const OrderRepository = repository(Order);
    let savedEvents: readonly DomainEvent[] = [];

    const draft = Order.create({
      id: "ord_2",
      customerEmail: "b@example.com",
      status: "pending",
    });
    const placed = draft.place();
    if (!placed.ok) {
      throw new Error("Expected Order.place to succeed");
    }

    const uow = new UnitOfWork({ txId: "tx_uow" });
    const boundRepo = uow.bindRepository(OrderRepository, {
      async get() {
        return null;
      },
      async save(_agg, events) {
        savedEvents = events;
      },
    });

    await boundRepo.save(draft);

    expect(savedEvents).toEqual([
      { type: "OrderPlaced", payload: { orderId: "ord_2" } },
    ]);
    expect(Order.drainEvents(draft)).toEqual([]);
    expect(uow.events).toEqual([
      { type: "OrderPlaced", payload: { orderId: "ord_2" } },
    ]);

    uow.rollback();

    expect(uow.events).toEqual([]);
  });

  it("throws RepositoryConflictError when save() is called on a rolled-back UnitOfWork", async () => {
    const OrderRepository = repository(Order);
    let rawSaveCalled = false;

    const draft = Order.create({
      id: "ord_3",
      customerEmail: "c@example.com",
      status: "pending",
    });
    const placed = draft.place();
    if (!placed.ok) {
      throw new Error("Expected Order.place to succeed");
    }

    const uow = new UnitOfWork({ txId: "tx_uow" });
    const boundRepo = uow.bindRepository(OrderRepository, {
      async get() {
        return null;
      },
      async save() {
        rawSaveCalled = true;
      },
    });

    uow.rollback();

    await expect(boundRepo.save(draft)).rejects.toThrow(/conflict/i);
    expect(rawSaveCalled).toBe(false);
    expect(Order.drainEvents(draft)).toHaveLength(1);
  });

  it("throws when repository implementation is missing save() in UnitOfWork", () => {
    const OrderRepository = repository(Order);
    const uow = new UnitOfWork({ txId: "tx_uow" });

    expect(() =>
      uow.bindRepository(OrderRepository, {
        async get() {
          return null;
        },
      } as never),
    ).toThrow(/missing method "save"/i);
  });

  it("rejects saving an instance that the aggregate did not produce", async () => {
    let savedState: unknown;
    const order = Order.create({ id: "ord_4", customerEmail: "d@example.com", status: "pending" });
    const orders = new UnitOfWork(undefined).bindRepository(repository(Order), {
      get: async () => null,
      save: async (instance) => {
        savedState = instance.state;
      },
    });

    const forged = { ...order, state: { ...order.state, status: "placed" as const } };

    await expect(orders.save(forged)).rejects.toThrow(/requires an instance from Order\.create\(\)/);
    expect(savedState).toBeUndefined();
  });

  it("saves the changes that actions made to a loaded aggregate", async () => {
    let savedState: unknown;
    const stored = { id: "ord_7", customerEmail: "g@example.com", status: "pending" };
    const orders = new UnitOfWork(undefined).bindRepository(repository(Order), {
      get: async () => Order.rehydrate(stored, 1),
      save: async ({ state }) => {
        savedState = state;
      },
    });

    const order = await orders.get("ord_7");
    order?.place();
    if (order) await orders.save(order);

    expect(savedState).toEqual({ ...stored, status: "placed" });
  });

  it("does not accept an instance of another aggregate", () => {
    const Customer = aggregate("Customer", {
      state: Order.state,
      errors: {},
      actions: {},
    });
    const Orders = repository(Order);
    type SavedOrder = Parameters<InferPortMethods<typeof Orders>["save"]>[0];

    expectTypeOf<ReturnType<typeof Customer.create>>().not.toMatchTypeOf<SavedOrder>();
  });

  it("rejects a second save in the same transaction", async () => {
    const savedIds: string[] = [];
    const orders = new UnitOfWork(undefined).bindRepository(repository(Order), {
      get: async () => null,
      save: async ({ state }) => {
        savedIds.push(state.id);
      },
    });
    const createOrder = (id: string) =>
      Order.create({ id, customerEmail: "e@example.com", status: "pending" });

    await orders.save(createOrder("ord_5"));

    await expect(orders.save(createOrder("ord_6"))).rejects.toThrow(/at most one aggregate/);
    expect(savedIds).toEqual(["ord_5"]);
  });

  function createPlaceOrderCommand(OrderRepository: ReturnType<typeof repository<"Order", OrderState>>) {
    return command({
      access: "public",
      schema: {
        input: t.object({ id: t.string(), customerEmail: t.string() }),
        output: t.object({ id: t.string() }),
        errors: Order.errors.pick("alreadyPlaced"),
      },
      uses: { orders: OrderRepository },
      async run({ input, uses, ok, fail }) {
        const draft = Order.create({
          id: input.id,
          customerEmail: input.customerEmail,
          status: "pending",
        });
        const placed = draft.place();
        if (!placed.ok) {
          return fail.alreadyPlaced(placed.data);
        }
        await uses.orders.save(draft);
        return ok({ id: draft.state.id });
      },
      examples: [
        {
          name: "conflict returns 409",
          input: { id: "ord_1", customerEmail: "a@example.com" },
          given: { orders: { save: { ok: false, error: "conflict" } } },
          expect: { error: "conflict" },
        },
      ],
    });
  }
});
