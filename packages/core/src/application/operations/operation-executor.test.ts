import { describe, expect, it } from "vitest";
import { err } from "../../domain/results/result";
import { t } from "../../schema/t";
import { command, query } from "./operation";
import type { OperationAccess } from "../access/access";
import { OperationExecutor } from "./operation-executor";
import { adapter, readPort } from "../ports/ports";
import { defineRoles } from "../access/roles";

const roles = defineRoles("customer", "staff");

function makeStaffNoteCommand() {
  return command({
    access: roles.any("staff"),
    schema: {
      input: t.object({ note: t.string() }),
      output: t.object({ saved: t.boolean() }),
      errors: {},
    },
    uses: {},
    run: ({ ok }) => ok({ saved: true }),
    examples: [
      {
        name: "staff saves note",
        input: { note: "hi" },
        actor: { id: "staff_1", role: "staff" },
        expect: { output: { saved: true } },
      },
    ],
  });
}

function makePlaceOrderCommand(CartViews: ReturnType<typeof readPort<{ countItems(cartId: string): Promise<number> }>>) {
  return command({
    access: roles.any("customer"),
    schema: {
      input: t.object({ cartId: t.string() }),
      output: t.object({ orderId: t.string(), itemCount: t.int() }),
      errors: {
        emptyCart: t.object({ cartId: t.string() }),
      },
    },
    uses: { cartViews: CartViews },
    async run({ input, uses, ok, fail }) {
      const count = await uses.cartViews.countItems(input.cartId);
      if (count === 0) {
        return fail.emptyCart({ cartId: input.cartId });
      }
      return ok({ orderId: `ord_${input.cartId}`, itemCount: count });
    },
    examples: [
      {
        name: "empty",
        input: { cartId: "c1" },
        actor: { id: "cust_1", role: "customer" },
        given: { cartViews: { countItems: 0 } },
        expect: { error: "emptyCart", data: { cartId: "c1" } },
      },
    ],
  });
}

describe("OperationExecutor", () => {
  it("returns notFound when operationName is unknown", async () => {
    const executor = new OperationExecutor({ operations: {} });

    const outcome = await executor.execute({
      name: "test.unknown",
      input: {},
    });

    expect(outcome).toEqual({ ok: false, error: "notFound" });
  });

  it("returns invalidInput on schema failure", async () => {
    const createItem = command({
      access: "public",
      schema: {
        input: t.object({
          name: t.string(),
          quantity: t.int().min(1),
        }),
        output: t.object({ id: t.string() }),
        errors: {},
      },
      uses: {},
      run: ({ ok }) => ok({ id: "item_1" }),
      examples: [
        {
          name: "valid",
          input: { name: "Book", quantity: 1 },
          actor: null,
          expect: { output: { id: "item_1" } },
        },
      ],
    });

    const executor = new OperationExecutor({
      operations: { "catalog.createItem": createItem },
    });

    const outcome = await executor.execute({
      name: "catalog.createItem",
      input: { name: 123, quantity: 0 },
      actor: null,
    });

    expect(outcome).toEqual({
      ok: false,
      error: "invalidInput",
      data: {
        issues: [
          { path: ["name"], code: "invalid_type", message: "Expected string" },
          { path: ["quantity"], code: "too_small", message: "Expected integer >= 1" },
        ],
      },
    });
  });

  it("returns unauthenticated when auth resolves null for a protected operation", async () => {
    const executor = new OperationExecutor({
      operations: { "admin.saveNote": makeStaffNoteCommand() },
      authenticate: () => null,
    });

    const outcome = await executor.execute({
      name: "admin.saveNote",
      input: { note: "hi" },
    });

    expect(outcome).toEqual({ ok: false, error: "unauthenticated" });
  });

  it("returns forbidden when actor role does not match operation access", async () => {
    const executor = new OperationExecutor({
      operations: { "admin.saveNote": makeStaffNoteCommand() },
      authenticate: (call) =>
          call.headers?.authorization === "Bearer customer"
            ? { id: "cust_1", role: "customer" }
            : null,
    });

    const outcome = await executor.execute({
      name: "admin.saveNote",
      input: { note: "hi" },
      headers: { authorization: "Bearer customer" },
    });

    expect(outcome).toEqual({ ok: false, error: "forbidden" });
  });

  it("executes operation when actor role matches", async () => {
    const executor = new OperationExecutor({
      operations: { "admin.saveNote": makeStaffNoteCommand() },
      authenticate: (call) =>
          call.headers?.authorization === "Bearer staff"
            ? { id: "staff_1", role: "staff" }
            : null,
    });

    const outcome = await executor.execute({
      name: "admin.saveNote",
      input: { note: "hi" },
      headers: { authorization: "Bearer staff" },
    });

    expect(outcome).toEqual({ ok: true, data: { saved: true } });
  });

  it("returns declared error when command calls fail.<error>()", async () => {
    const CartViews = readPort<{ countItems(cartId: string): Promise<number> }>("cartViews");
    const executor = new OperationExecutor({
      operations: { "ordering.placeOrder": makePlaceOrderCommand(CartViews) },
      adapters: [adapter(CartViews, { countItems: async () => 0 })],
    });

    const outcome = await executor.execute({
      name: "ordering.placeOrder",
      input: { cartId: "empty" },
      actor: { id: "cust_1", role: "customer" },
    });

    expect(outcome).toEqual({ ok: false, error: "emptyCart", data: { cartId: "empty" } });
  });

  it("wraps command execution in TransactionPort on ok()", async () => {
    const CartViews = readPort<{ countItems(cartId: string): Promise<number> }>("cartViews");
    const txCalls: string[] = [];
    const executor = new OperationExecutor({
      operations: { "ordering.placeOrder": makePlaceOrderCommand(CartViews) },
      adapters: [adapter(CartViews, { countItems: async () => 3 })],
      transaction: {
        async run(fn) {
          txCalls.push("begin");
          const res = await fn({ txId: "tx_1" });
          txCalls.push("commit");
          return res;
        },
      },
    });

    const outcome = await executor.execute({
      name: "ordering.placeOrder",
      input: { cartId: "full" },
      actor: { id: "cust_1", role: "customer" },
    });

    expect(outcome).toEqual({ ok: true, data: { orderId: "ord_full", itemCount: 3 } });
    expect(txCalls).toEqual(["begin", "commit"]);
  });

  it("skips TransactionPort when executing a query", async () => {
    const ping = query({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({ pong: t.boolean() }),
        errors: {},
      },
      uses: {},
      run: ({ ok }) => ok({ pong: true }),
      examples: [{ name: "pings", input: {}, actor: null, expect: { output: { pong: true } } }],
    });

    const txCalls: string[] = [];
    const executor = new OperationExecutor({
      operations: { "health.ping": ping },
      transaction: {
        async run(fn) {
          txCalls.push("begin");
          return fn({ txId: "tx_1" });
        },
      },
    });

    const outcome = await executor.execute({ name: "health.ping", input: {} });

    expect(outcome).toEqual({ ok: true, data: { pong: true } });
    expect(txCalls).toEqual([]);
  });

  it("maps invalid operation output to internal without becoming", async () => {
    const badOutputOp = query({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({ count: t.int().min(1) }),
        errors: {},
      },
      uses: {},
      run: ({ ok }) => ok({ count: 0 }),
      examples: [{ name: "valid", input: {}, actor: null, expect: { output: { count: 1 } } }],
    });

    const executor = new OperationExecutor({ operations: { "test.badOutput": badOutputOp } });

    const outcome = await executor.execute({ name: "test.badOutput", input: {} });

    expect(outcome).toEqual({ ok: false, error: "internal" });
  });

  it("maps undeclared error results to internal", async () => {
    const undeclaredErrOp = query({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({ ok: t.boolean() }),
        errors: {},
      },
      uses: {},
      run: () => err("secretFailure", { detail: "internal" }) as never,
      examples: [{ name: "valid", input: {}, actor: null, expect: { output: { ok: true } } }],
    });

    const executor = new OperationExecutor({ operations: { "test.undeclared": undeclaredErrOp } });

    const outcome = await executor.execute({ name: "test.undeclared", input: {} });

    expect(outcome).toEqual({ ok: false, error: "internal" });
  });

  it("maps invalid declared-error payload to internal", async () => {
    const badErrPayloadOp = query({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({ ok: t.boolean() }),
        errors: { invalidState: t.object({ code: t.int().min(100) }) },
      },
      uses: {},
      run: () => err("invalidState", { code: 1 }) as never,
      examples: [
        { name: "err", input: {}, actor: null, expect: { error: "invalidState", data: { code: 100 } } },
      ],
    });

    const executor = new OperationExecutor({ operations: { "test.badErr": badErrPayloadOp } });

    const outcome = await executor.execute({ name: "test.badErr", input: {} });

    expect(outcome).toEqual({ ok: false, error: "internal" });
  });

  it("rolls back the transaction and reports the error when command output is invalid", async () => {
    const saveNote = command({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({ count: t.int().min(1) }),
        errors: {},
      },
      uses: {},
      run: ({ ok }) => ok({ count: 0 }),
      examples: [{ name: "valid", input: {}, expect: { output: { count: 1 } } }],
    });
    const transactionLog: string[] = [];
    const reportedErrors: unknown[] = [];
    const executor = new OperationExecutor({
      operations: { "notes.save": saveNote },
      transaction: {
        async run(fn) {
          try {
            const result = await fn(undefined);
            transactionLog.push("commit");
            return result;
          } catch (error) {
            transactionLog.push("rollback");
            throw error;
          }
        },
      },
      onError: (error) => reportedErrors.push(error),
    });

    const outcome = await executor.execute({ name: "notes.save", input: {} });

    expect(outcome).toEqual({ ok: false, error: "internal" });
    expect(transactionLog).toEqual(["rollback"]);
    expect(reportedErrors).toEqual([
      expect.objectContaining({
        message: expect.stringContaining("Output does not match its schema: count:"),
      }),
    ]);
  });

  it("maps unexpected exceptions to internal without leaking error details", async () => {
    const throwingOp = command({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({}),
        errors: {},
      },
      uses: {},
      run: () => {
        throw new Error("DB password leaked: secret123");
      },
      examples: [{ name: "valid", input: {}, actor: null, expect: { output: {} } }],
    });

    const executor = new OperationExecutor({ operations: { "test.throwing": throwingOp } });

    const outcome = await executor.execute({ name: "test.throwing", input: {} });

    expect(outcome).toEqual({ ok: false, error: "internal" });
    expect(JSON.stringify(outcome)).not.toContain("secret123");
  });

  it("throws at construction when an operation port lacks a matching adapter", () => {
    const CartViews = readPort<{ countItems(cartId: string): Promise<number> }>("cartViews");
    const countCart = query({
      access: "public",
      schema: {
        input: t.object({ cartId: t.string() }),
        output: t.object({ count: t.int() }),
        errors: {},
      },
      uses: { cartViews: CartViews },
      async run({ input, uses, ok }) {
        return ok({ count: await uses.cartViews.countItems(input.cartId) });
      },
      examples: [
        {
          name: "counts",
          input: { cartId: "c1" },
          actor: null,
          given: { cartViews: { countItems: 1 } },
          expect: { output: { count: 1 } },
        },
      ],
    });

    expect(
      () => new OperationExecutor({ operations: { "cart.count": countCart } }),
    ).toThrow(/cartViews/i);
  });

  it("invokes onError hook when execution throws before returning 500", async () => {
    const boom = new Error("DB connection lost");
    const throwingOp = command({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({}),
        errors: {},
      },
      uses: {},
      run: () => {
        throw boom;
      },
      examples: [{ name: "valid", input: {}, actor: null, expect: { output: {} } }],
    });

    const recorded: Array<{ error: unknown; name: string }> = [];
    const executor = new OperationExecutor({
      operations: { "test.throwing": throwingOp },
      onError(error, call) {
        recorded.push({ error, name: call.name });
      },
    });

    const outcome = await executor.execute({ name: "test.throwing", input: {} });

    expect(outcome).toEqual({ ok: false, error: "internal" });
    expect(recorded).toEqual([{ error: boom, name: "test.throwing" }]);
  });

  it("rejects malformed guard access without check function at operation construction", () => {
    const malformedGuard = {
      kind: "guard",
      roles: roles.any("customer"),
      input: t.object({ id: t.string() }),
      uses: {},
    };

    expect(() =>
      query({
        access: malformedGuard as unknown as OperationAccess,
        schema: {
          input: t.object({ id: t.string() }),
          output: t.object({ ok: t.boolean() }),
          errors: {},
        },
        uses: {},
        run: ({ ok }) => ok({ ok: true }),
        examples: [
          {
            name: "guarded",
            input: { id: "1" },
            actor: { id: "u1", role: "customer" },
            expect: { output: { ok: true } },
          },
        ],
      }),
    ).toThrow(/guard/i);
  });

  it("rolls back the transaction when a command returns a declared error", async () => {
    const CartViews = readPort<{ countItems(cartId: string): Promise<number> }>("cartViews");
    const transactionLog: string[] = [];
    const executor = new OperationExecutor({
      operations: { "ordering.placeOrder": makePlaceOrderCommand(CartViews) },
      adapters: [adapter(CartViews, { countItems: async () => 0 })],
      transaction: {
        async run(fn) {
          try {
            const result = await fn(undefined);
            transactionLog.push("commit");
            return result;
          } catch (error) {
            transactionLog.push("rollback");
            throw error;
          }
        },
      },
    });

    const outcome = await executor.execute({
      name: "ordering.placeOrder",
      input: { cartId: "empty" },
      actor: { id: "cust_1", role: "customer" },
    });

    expect(outcome).toEqual({ ok: false, error: "emptyCart", data: { cartId: "empty" } });
    expect(transactionLog).toEqual(["rollback"]);
  });

  it("throws at construction when a port has two adapters", () => {
    const CartViews = readPort<{ countItems(cartId: string): Promise<number> }>("cartViews");

    expect(
      () =>
        new OperationExecutor({
          operations: {},
          adapters: [
            adapter(CartViews, { countItems: async () => 1 }),
            adapter(CartViews, { countItems: async () => 2 }),
          ],
        }),
    ).toThrow('Port "cartViews" has more than one adapter.');
  });
});
