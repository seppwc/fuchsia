import { describe, expect, expectTypeOf, it } from "vitest";
import { aggregate } from "../domain/aggregate";
import { event, type DomainEvent } from "../domain/event";
import { serve } from "../http/node-server";
import { t } from "../schema/t";
import { runExamples } from "../testing/run-examples";
import { command, query } from "./operation";
import { OperationExecutor, type TransactionPort } from "./operation-executor";
import { adapter, type WritePort } from "./ports";
import { isRepository, repository } from "./repository";
import { UnitOfWork } from "./unit-of-work";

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

interface OrderLookups {
  byEmail(email: string): Promise<{ state: OrderState; version: number } | null>;
  listForCustomer(email: string): Promise<{ state: OrderState; version: number }[]>;
}

describe("repository and UnitOfWork", () => {
  it("supports custom lookup methods on repository<TExtra>(Aggregate) and narrows them via .pick()", () => {
    const Orders = repository<OrderLookups, "Order", OrderState>(Order);
    const NarrowedOrders = Orders.pick("get", "byEmail");

    expect(Orders.name).toBe("Order");
    expect(Orders.kind).toBe("write");
    expect(isRepository(Orders)).toBe(true);
    expect(isRepository(NarrowedOrders)).toBe(true);
    expect(NarrowedOrders.token).toBe(Orders.token);
    expect(NarrowedOrders.allowedMethods).toEqual(["get", "byEmail"]);
    expectTypeOf(Orders).toMatchTypeOf<WritePort<unknown>>();

    const validCommand = command({
      access: "public",
      input: t.object({ email: t.string() }),
      output: t.object({ found: t.boolean() }),
      errors: {},
      uses: { orders: NarrowedOrders },
      async run({ input, uses, ok }) {
        const found = await uses.orders.byEmail(input.email);
        return ok({ found: found !== null });
      },
      examples: [
        {
          name: "returns false when missing",
          input: { email: "a@example.com" },
          given: { orders: { byEmail: null } },
          expect: { output: { found: false } },
        },
      ],
    });

    expect(validCommand.kind).toBe("command");
  });

  it("rejects repository and narrowed repository on query() at compile time and runtime", () => {
    const Orders = repository<OrderLookups, "Order", OrderState>(Order);
    const NarrowedOrders = Orders.pick("get", "byEmail");

    expect(() =>
      query({
        access: "public",
        input: t.object({}),
        output: t.object({}),
        errors: {},
        // @ts-expect-error repository is a write port and must be rejected on query
        uses: { orders: Orders },
        async run({ ok }) {
          return ok({});
        },
        examples: [{ name: "rejected", input: {}, expect: { output: {} } }],
      }),
    ).toThrow(/readPort/);

    expect(() =>
      query({
        access: "public",
        input: t.object({}),
        output: t.object({}),
        errors: {},
        // @ts-expect-error narrowed repository is still a write port and must be rejected on query
        uses: { orders: NarrowedOrders },
        async run({ ok }) {
          return ok({});
        },
        examples: [{ name: "rejected", input: {}, expect: { output: {} } }],
      }),
    ).toThrow(/readPort/);
  });

  it("validates repository.pick() arguments against empty or unexposed methods", () => {
    const Orders = repository<OrderLookups, "Order", OrderState>(Order);
    const NarrowedOrders = Orders.pick("get", "byEmail");

    expect(() => Orders.pick()).toThrow(/at least one method/i);
    expect(() => NarrowedOrders.pick("listForCustomer" as never)).toThrow(/not available/i);
  });

  it("binds tx to repository.save via UnitOfWork without AsyncLocalStorage", async () => {
    const Orders = repository(Order);
    const txToken = { txId: "tx_123" };
    let receivedTx: unknown;
    let savedOrderId: string | undefined;

    const placeOrder = createPlaceOrderCommand(Orders);
    const transaction: TransactionPort = {
      async run(fn) {
        return fn(txToken);
      },
    };

    const executor = new OperationExecutor({
      operations: { "ordering.placeOrder": placeOrder },
      adapters: [
        adapter(Orders, {
          async get() {
            return null;
          },
          async save(agg, tx) {
            receivedTx = tx;
            savedOrderId = agg.state.id;
          },
        }),
      ],
      transaction,
    });

    const outcome = await executor.execute({
      operationName: "ordering.placeOrder",
      input: { id: "ord_1", customerEmail: "a@example.com" },
    });

    expect(outcome).toEqual({ status: 200, body: { ok: true, data: { id: "ord_1" } } });
    expect(receivedTx).toBe(txToken);
    expect(savedOrderId).toBe("ord_1");
  });

  it("maps repository conflict result to HTTP 409 conflict and leaves neither state nor events committed", async () => {
    const Orders = repository(Order);
    const committedState = new Map<string, OrderState>();
    const committedEvents: DomainEvent[] = [];
    let rolledBack = false;
    const placeOrder = createPlaceOrderCommand(Orders);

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

    const server = await serve({
      contexts: { "ordering.placeOrder": placeOrder },
      adapters: [
        adapter(Orders, {
          async get() {
            return null;
          },
          async save(agg, tx, events) {
            const fakeTx = tx as FakeTx;
            fakeTx.stagedState.set(agg.state.id, agg.state);
            fakeTx.stagedEvents.push(...events);
            return { ok: false, error: "conflict" };
          },
        }),
      ],
      transaction,
      port: 0,
    });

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
    const Orders = repository(Order);
    const placeOrder = createPlaceOrderCommand(Orders);

    const exampleResult = await runExamples({ "ordering.placeOrder": placeOrder });

    expect(exampleResult.ok).toBe(true);
    expect(exampleResult.passed).toBe(1);
  });

  it("drains pending aggregate events on save and discards them if tx rolls back", async () => {
    const Orders = repository(Order);
    let savedEvents: readonly DomainEvent[] = [];

    const draft = Order.create({
      id: "ord_2",
      customerEmail: "b@example.com",
      status: "pending",
    });
    const placed = Order.place(draft);
    if (!placed.ok) {
      throw new Error("Expected Order.place to succeed");
    }

    const uow = new UnitOfWork({ txId: "tx_uow" });
    const boundRepo = uow.bindRepository(Orders, {
      async get() {
        return null;
      },
      async save(_agg, _tx, events) {
        savedEvents = events;
      },
    });

    await boundRepo.save(placed.value);

    expect(savedEvents).toEqual([
      { type: "OrderPlaced", payload: { orderId: "ord_2" } },
    ]);
    expect(Order.drainEvents(placed.value)).toEqual([]);
    expect(uow.events).toEqual([
      { type: "OrderPlaced", payload: { orderId: "ord_2" } },
    ]);

    uow.rollback();

    expect(uow.events).toEqual([]);
  });

  it("throws RepositoryConflictError when save() is called on a rolled-back UnitOfWork", async () => {
    const Orders = repository(Order);
    let rawSaveCalled = false;

    const draft = Order.create({
      id: "ord_3",
      customerEmail: "c@example.com",
      status: "pending",
    });
    const placed = Order.place(draft);
    if (!placed.ok) {
      throw new Error("Expected Order.place to succeed");
    }

    const uow = new UnitOfWork({ txId: "tx_uow" });
    const boundRepo = uow.bindRepository(Orders, {
      async get() {
        return null;
      },
      async save() {
        rawSaveCalled = true;
      },
    });

    uow.rollback();

    await expect(boundRepo.save(placed.value)).rejects.toThrow(/conflict/i);
    expect(rawSaveCalled).toBe(false);
    expect(Order.drainEvents(placed.value)).toHaveLength(1);
  });

  it("throws when repository implementation is missing save() in UnitOfWork", () => {
    const Orders = repository(Order);
    const uow = new UnitOfWork({ txId: "tx_uow" });

    expect(() =>
      uow.bindRepository(Orders, {
        async get() {
          return null;
        },
      } as never),
    ).toThrow(/missing method "save"/i);
  });

  function createPlaceOrderCommand(Orders: ReturnType<typeof repository<Record<never, never>, "Order", OrderState>>) {
    return command({
      access: "public",
      input: t.object({ id: t.string(), customerEmail: t.string() }),
      output: t.object({ id: t.string() }),
      errors: Order.errors.pick("alreadyPlaced"),
      uses: { orders: Orders },
      async run({ input, uses, ok, fail }) {
        const draft = Order.create({
          id: input.id,
          customerEmail: input.customerEmail,
          status: "pending",
        });
        const placed = Order.place(draft);
        if (!placed.ok) {
          return fail.alreadyPlaced(placed.data);
        }
        await uses.orders.save(placed.value);
        return ok({ id: placed.value.state.id });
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
