import { describe, expect, it } from "vitest";
import { aggregate } from "../../domain/aggregates/aggregate";
import { event } from "../../domain/events/event";
import { app } from "../../composition/app";
import { serve } from "../../http/server/node-server";
import { t } from "../../schema/t";
import type { CommandReceipt, IdempotencyStore } from "./idempotency";
import { command, query } from "./operation";
import { OperationExecutor } from "./operation-executor";
import type { TransactionPort } from "../transaction";
import { adapter } from "../ports/ports";
import { repository } from "../ports/repository";

const OrderPlaced = event("OrderPlaced", t.object({ orderId: t.string() }));

const Order = aggregate("Order", {
  state: t.object({ id: t.string() }),
  errors: {},
  actions: {
    place({ state, emit }) {
      emit(OrderPlaced.create({ orderId: state.id }));
      return state;
    },
  },
});

const OrderRepository = repository(Order);
const PLACED_AT = new Date("2026-01-02T03:04:05.000Z");
const directTransaction: TransactionPort = { run: (fn) => fn(undefined) };

const placeOrder = command({
  access: "public",
  schema: {
    input: t.object({ id: t.string() }),
    output: t.object({ id: t.string(), placedAt: t.date() }),
    errors: { soldOut: t.void() },
  },
  uses: { orders: OrderRepository },
  async run({ input, uses, ok, fail }) {
    if (input.id === "sold_out") return fail.soldOut();
    const order = Order.create({ id: input.id });
    order.place();
    await uses.orders.save(order);
    return ok({ id: input.id, placedAt: PLACED_AT });
  },
  examples: [{ name: "sold out", input: { id: "sold_out" }, expect: { error: "soldOut" } }],
});

const cancelOrder = command({
  access: "public",
  schema: {
    input: t.object({ id: t.string() }),
    output: t.object({ cancelled: t.boolean() }),
    errors: {},
  },
  uses: {},
  run: ({ ok }) => ok({ cancelled: true }),
  examples: [{ name: "cancels", input: { id: "1" }, expect: { output: { cancelled: true } } }],
});

const countOrders = query({
  access: "public",
  schema: {
    input: t.object({}),
    output: t.object({ total: t.int() }),
    errors: {},
  },
  uses: {},
  run: ({ ok }) => ok({ total: 1 }),
  examples: [{ name: "counts", input: {}, expect: { output: { total: 1 } } }],
});

describe("idempotency keys", () => {
  it("returns the first output again, without saving or dispatching twice", async () => {
    const { executor, savedIds, dispatchedTypes } = createExecutor();
    const call = {
      name: "orders.placeOrder",
      input: { id: "ord_1" },
      idempotencyKey: "key_1",
    };

    const first = await executor.execute(call);
    const second = await executor.execute(call);

    expect(first).toEqual({ ok: true, data: { id: "ord_1", placedAt: PLACED_AT } });
    expect(second).toEqual(first);
    expect(savedIds).toEqual(["ord_1"]);
    expect(dispatchedTypes).toEqual(["OrderPlaced"]);
  });

  it("refuses a key that was used with another input", async () => {
    const { executor, savedIds } = createExecutor();
    const call = { name: "orders.placeOrder", idempotencyKey: "key_1" };
    await executor.execute({ ...call, input: { id: "ord_1" } });

    const outcome = await executor.execute({ ...call, input: { id: "ord_2" } });

    expect(outcome).toMatchObject({
      error: "invalidInput",
      data: { issues: [{ code: "idempotency_key_reused" }] },
    });
    expect(savedIds).toEqual(["ord_1"]);
  });

  it("keeps the keys of actors and commands apart", async () => {
    const { executor, savedIds } = createExecutor();
    const call = { input: { id: "ord_1" }, idempotencyKey: "key_1" };
    const ada = { id: "ada", role: "customer" };
    const grace = { id: "grace", role: "customer" };

    await executor.execute({ ...call, name: "orders.placeOrder", actor: ada });
    await executor.execute({ ...call, name: "orders.placeOrder", actor: grace });
    const cancelled = await executor.execute({ ...call, name: "orders.cancelOrder", actor: ada });

    expect(savedIds).toEqual(["ord_1", "ord_1"]);
    expect(cancelled).toEqual({ ok: true, data: { cancelled: true } });
  });

  it("does not remember a failure", async () => {
    const { executor, receipts } = createExecutor();

    const outcome = await executor.execute({
      name: "orders.placeOrder",
      input: { id: "sold_out" },
      idempotencyKey: "key_1",
    });

    expect(outcome).toEqual({ ok: false, error: "soldOut" });
    expect(receipts.size).toBe(0);
  });

  it.each([
    { idempotencyKey: "", code: "invalid_idempotency_key" },
    { idempotencyKey: "k".repeat(256), code: "invalid_idempotency_key" },
  ])("refuses the key $idempotencyKey", async ({ idempotencyKey, code }) => {
    const { executor } = createExecutor();

    const outcome = await executor.execute({
      name: "orders.placeOrder",
      input: { id: "ord_1" },
      idempotencyKey,
    });

    expect(outcome).toMatchObject({ error: "invalidInput", data: { issues: [{ code }] } });
  });

  it("refuses a key for a command when there is no store, but ignores it for a query", async () => {
    const executor = new OperationExecutor({
      operations: { "orders.cancelOrder": cancelOrder, "orders.countOrders": countOrders },
    });

    const cancelled = await executor.execute({
      name: "orders.cancelOrder",
      input: { id: "ord_1" },
      idempotencyKey: "key_1",
    });
    const counted = await executor.execute({
      name: "orders.countOrders",
      input: {},
      idempotencyKey: "key_1",
    });

    expect(cancelled).toMatchObject({ data: { issues: [{ code: "idempotency_unsupported" }] } });
    expect(counted).toEqual({ ok: true, data: { total: 1 } });
  });

  it("requires a transaction", () => {
    const { store } = createStore();

    expect(() => new OperationExecutor({ operations: {}, idempotency: store })).toThrow(
      /require a transaction/,
    );
  });

  it("reads the key from the Idempotency-Key header", async () => {
    const { store, receipts } = createStore();
    const server = await serve(app({
      contexts: { operations: { "orders.cancelOrder": cancelOrder } },
      transaction: directTransaction,
      idempotency: store,
    }), { port: 0 });

    await fetch(`${server.url}/rpc/orders.cancelOrder`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "key_1" },
      body: JSON.stringify({ id: "ord_1" }),
    });
    await server.close();

    expect([...receipts.keys()]).toEqual(['["orders.cancelOrder",null,"key_1"]']);
  });

  function createStore() {
    const receipts = new Map<string, string>();
    const store: IdempotencyStore = {
      reserve: async (key) => {
        const receipt = receipts.get(key);
        return receipt === undefined ? null : (JSON.parse(receipt) as CommandReceipt);
      },
      save: async (key, receipt) => void receipts.set(key, JSON.stringify(receipt)),
    };
    return { store, receipts };
  }

  function createExecutor() {
    const savedIds: string[] = [];
    const dispatchedTypes: string[] = [];
    const { store, receipts } = createStore();
    const executor = new OperationExecutor({
      operations: { "orders.placeOrder": placeOrder, "orders.cancelOrder": cancelOrder },
      adapters: [
        adapter(OrderRepository, {
          get: async () => null,
          save: async ({ state }) => void savedIds.push(state.id),
        }),
      ],
      transaction: directTransaction,
      idempotency: store,
      eventDispatcher: {
        dispatch: (events) => void dispatchedTypes.push(...events.map(({ type }) => type)),
      },
    });
    return { executor, savedIds, dispatchedTypes, receipts };
  }
});
