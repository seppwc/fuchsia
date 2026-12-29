import { describe, expect, expectTypeOf, it } from "vitest";
import { t } from "../../schema/t";
import { runExamples } from "../../testing/run-examples";
import { guard } from "./guard";
import { command, query } from "../operations/operation";
import { OperationExecutor } from "../operations/operation-executor";
import { adapter, writePort, readPort } from "../ports/ports";
import { defineRoles } from "./roles";

interface OrderRecord {
  readonly id: string;
  readonly customerId: string;
}

const roles = defineRoles("customer", "staff");
const OrderViews = readPort<{
  findById(orderId: string): Promise<OrderRecord | null>;
}>("orderViews");

describe("guard", () => {
  it("rejects missing or incompatible guard input on operation via @ts-expect-error", () => {
    const orderOwnerGuard = createOrderOwnerGuard();

    command({
      access: orderOwnerGuard,
      schema: {
        input: t.object({ orderId: t.id("order"), reason: t.string() }),
        output: t.object({ cancelled: t.boolean() }),
        errors: {},
      },
      uses: {},
      run({ resource, ok }) {
        expectTypeOf(resource).toEqualTypeOf<OrderRecord>();
        return ok({ cancelled: true });
      },
      examples: [
        {
          name: "cancels owned order",
          input: { orderId: "ord_1" as never, reason: "changed mind" },
          actor: { id: "cust_1", role: "customer" },
          given: {
            orders: { findById: { id: "ord_1", customerId: "cust_1" } },
          },
          expect: { output: { cancelled: true } },
        },
      ],
    });

    command({
      access: orderOwnerGuard,
      schema: {
        // @ts-expect-error missing guard input field `orderId`
        input: t.object({ reason: t.string() }),
        output: t.object({ cancelled: t.boolean() }),
        errors: {},
      },
      uses: {},
      run({ ok }) {
        return ok({ cancelled: true });
      },
      examples: [
        {
          name: "missing field",
          input: { reason: "changed mind" } as never,
          actor: { id: "cust_1", role: "customer" },
          expect: { output: { cancelled: true } },
        },
      ],
    });

    query({
      access: orderOwnerGuard,
      schema: {
        // @ts-expect-error incompatible guard input field `orderId` (string instead of Id<"order">)
        input: t.object({ orderId: t.string() }),
        output: t.object({ id: t.string() }),
        errors: {},
      },
      uses: {},
      run({ resource, ok }) {
        return ok({ id: resource.id });
      },
      examples: [
        {
          name: "wrong type",
          input: { orderId: "ord_1" as never },
          actor: { id: "cust_1", role: "customer" },
          expect: { output: { id: "ord_1" } },
        },
      ],
    });
  });

  it("passes guard return value as typed resource to run without double loading", async () => {
    let loadCount = 0;
    const getOrderSummary = createGuardedOrderQuery(createOrderOwnerGuard());

    const executor = new OperationExecutor({
      operations: { "orders.getSummary": getOrderSummary },
      adapters: [
        adapter(OrderViews, {
          async findById(orderId) {
            loadCount += 1;
            return { id: orderId, customerId: "cust_1" };
          },
        }),
      ],
    });

    const outcome = await executor.execute({
      name: "orders.getSummary",
      input: { orderId: "ord_1" },
      actor: { id: "cust_1", role: "customer" },
    });

    expect(outcome).toEqual({ ok: true, data: { id: "ord_1" } });
    expect(loadCount).toBe(1);
  });

  it("maps guard deny.notFound() to a notFound failure", async () => {
    const getOrderSummary = createGuardedOrderQuery(createOrderOwnerGuard());
    const executor = new OperationExecutor({
      operations: { "orders.getSummary": getOrderSummary },
      adapters: [
        adapter(OrderViews, {
          async findById() {
            return null;
          },
        }),
      ],
    });

    const outcome = await executor.execute({
      name: "orders.getSummary",
      input: { orderId: "ord_missing" },
      actor: { id: "cust_1", role: "customer" },
    });

    expect(outcome).toEqual({ ok: false, error: "notFound" });
  });

  it("maps guard deny.forbidden() to a forbidden failure", async () => {
    const getOrderSummary = createGuardedOrderQuery(createOrderOwnerGuard());
    const executor = new OperationExecutor({
      operations: { "orders.getSummary": getOrderSummary },
      adapters: [
        adapter(OrderViews, {
          async findById(orderId) {
            return { id: orderId, customerId: "cust_1" };
          },
        }),
      ],
    });

    const outcome = await executor.execute({
      name: "orders.getSummary",
      input: { orderId: "ord_1" },
      actor: { id: "cust_2", role: "customer" },
    });

    expect(outcome).toEqual({ ok: false, error: "forbidden" });
  });

  it("maps guard deny.unauthenticated() to an unauthenticated failure", async () => {
    const tokenGuard = guard({
      access: "public",
      input: t.object({}),
      uses: {},
      check({ actor, deny }) {
        if (!actor) {
          return deny.unauthenticated();
        }
        return actor;
      },
    });
    const whoAmI = query({
      access: tokenGuard,
      schema: {
        input: t.object({}),
        output: t.object({ id: t.string() }),
        errors: {},
      },
      uses: {},
      run({ resource, ok }) {
        return ok({ id: resource.id });
      },
      examples: [
        {
          name: "unauthenticated",
          input: {},
          actor: null,
          expect: { error: "unauthenticated" },
        },
      ],
    });

    const executor = new OperationExecutor({
      operations: { "auth.whoAmI": whoAmI },
    });

    const outcome = await executor.execute({
      name: "auth.whoAmI",
      input: {},
      actor: null,
    });

    expect(outcome).toEqual({ ok: false, error: "unauthenticated" });
  });

  it("allows null actor through access: 'public' guard check", async () => {
    const publicGuard = guard({
      access: "public",
      input: t.object({}),
      uses: {},
      check({ actor }) {
        return { viewerId: actor ? actor.id : "anonymous" };
      },
    });
    const getViewer = query({
      access: publicGuard,
      schema: {
        input: t.object({}),
        output: t.object({ viewerId: t.string() }),
        errors: {},
      },
      uses: {},
      run({ resource, ok }) {
        return ok({ viewerId: resource.viewerId });
      },
      examples: [
        {
          name: "anonymous",
          input: {},
          actor: null,
          expect: { output: { viewerId: "anonymous" } },
        },
      ],
    });

    const executor = new OperationExecutor({
      operations: { "auth.getViewer": getViewer },
    });

    const outcome = await executor.execute({
      name: "auth.getViewer",
      input: {},
      actor: null,
    });

    expect(outcome).toEqual({ ok: true, data: { viewerId: "anonymous" } });
  });

  it.each([
    {
      label: "returns unauthenticated when actor is null for role-restricted guard",
      actor: null,
      expected: { ok: false, error: "unauthenticated" },
    },
    {
      label: "returns forbidden when actor role does not match guard access",
      actor: { id: "staff_1", role: "staff" },
      expected: { ok: false, error: "forbidden" },
    },
  ])("$label", async ({ actor, expected }) => {
    const getOrderSummary = createGuardedOrderQuery(createOrderOwnerGuard());
    const executor = new OperationExecutor({
      operations: { "orders.getSummary": getOrderSummary },
      adapters: [
        adapter(OrderViews, {
          async findById(orderId) {
            return { id: orderId, customerId: "cust_1" };
          },
        }),
      ],
    });

    const outcome = await executor.execute({
      name: "orders.getSummary",
      input: { orderId: "ord_1" },
      actor,
    });

    expect(outcome).toEqual(expected);
  });

  it("runs examples for guarded operations with guard.uses stubs", async () => {
    const getOrderSummary = createGuardedOrderQuery(createOrderOwnerGuard());

    const report = await runExamples({ "orders.getSummary": getOrderSummary });

    expect(report.ok).toBe(true);
    expect(report.passed).toBe(2);
    expect(report.failed).toBe(0);
  });

  it("rejects write ports in guard() at compile time and runtime", () => {
    const OrderStore = writePort<{ save(id: string): Promise<void> }>("orderStore");

    expect(() =>
      guard({
        access: roles.any("customer"),
        input: t.object({ orderId: t.string() }),
        // @ts-expect-error write ports are forbidden on guard()
        uses: { store: OrderStore },
        check: () => ({ ok: true }),
      }),
    ).toThrow(/readPort/i);
  });

  it.each([
    {
      label: "throws when guard() access is invalid",
      config: {
        access: "admin",
        input: t.object({}),
        uses: {},
        check: () => ({}),
      },
      pattern: /access/i,
    },
    {
      label: "throws when guard() input is not a schema",
      config: {
        access: "public",
        input: {},
        uses: {},
        check: () => ({}),
      },
      pattern: /input/i,
    },
    {
      label: "throws when guard() uses contains a non-port",
      config: {
        access: "public",
        input: t.object({}),
        uses: { bad: {} },
        check: () => ({}),
      },
      pattern: /must be a port/i,
    },
    {
      label: "throws when guard() check is not a function",
      config: {
        access: "public",
        input: t.object({}),
        uses: {},
        check: "not-a-fn",
      },
      pattern: /check/i,
    },
  ])("$label", ({ config, pattern }) => {
    expect(() => guard(config as never)).toThrow(pattern);
  });

  function createOrderOwnerGuard() {
    return guard({
      access: roles.any("customer"),
      input: t.object({ orderId: t.id("order") }),
      uses: { orders: OrderViews },
      async check({ actor, input, uses, deny }) {
        const order = await uses.orders.findById(input.orderId);
        if (!order) {
          return deny.notFound();
        }
        if (order.customerId !== actor.id) {
          return deny.forbidden();
        }
        return order;
      },
    });
  }

  function createGuardedOrderQuery(
    orderOwnerGuard: ReturnType<typeof createOrderOwnerGuard>,
  ) {
    return query({
      access: orderOwnerGuard,
      schema: {
        input: t.object({ orderId: t.id("order") }),
        output: t.object({ id: t.string() }),
        errors: {},
      },
      uses: {},
      run({ resource, ok }) {
        return ok({ id: resource.id });
      },
      examples: [
        {
          name: "owned order",
          input: { orderId: "ord_1" as never },
          actor: { id: "cust_1", role: "customer" },
          given: { orders: { findById: { id: "ord_1", customerId: "cust_1" } } },
          expect: { output: { id: "ord_1" } },
        },
        {
          name: "missing order",
          input: { orderId: "ord_2" as never },
          actor: { id: "cust_1", role: "customer" },
          given: { orders: { findById: null } },
          expect: { error: "notFound" },
        },
      ],
    });
  }
});
