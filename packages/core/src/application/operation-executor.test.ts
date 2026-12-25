import { describe, expect, it } from "vitest";
import { err } from "../domain/result";
import { t } from "../schema/t";
import { command, query, type OperationAccess } from "./operation";
import { OperationExecutor } from "./operation-executor";
import { adapter, readPort } from "./ports";
import { defineRoles } from "./roles";

const roles = defineRoles("customer", "staff");

function makeStaffNoteCommand() {
  return command({
    access: roles.any("staff"),
    input: t.object({ note: t.string() }),
    output: t.object({ saved: t.boolean() }),
    errors: {},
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
    input: t.object({ cartId: t.string() }),
    output: t.object({ orderId: t.string(), itemCount: t.int() }),
    errors: {
      emptyCart: t.object({ cartId: t.string() }),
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
  it("returns notFound (404) when operationName is unknown", async () => {
    const executor = new OperationExecutor({ operations: {} });

    const outcome = await executor.execute({
      operationName: "test.unknown",
      input: {},
    });

    expect(outcome).toEqual({ status: 404, body: { ok: false, error: "notFound" } });
  });

  it("returns invalidInput (400) on schema failure", async () => {
    const createItem = command({
      access: "public",
      input: t.object({
        name: t.string(),
        quantity: t.int().min(1),
      }),
      output: t.object({ id: t.string() }),
      errors: {},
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
      operationName: "catalog.createItem",
      input: { name: 123, quantity: 0 },
      actor: null,
    });

    expect(outcome.status).toBe(400);
    expect(outcome.body).toEqual({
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

  it("returns unauthenticated (401) when auth resolves null for a protected operation", async () => {
    const executor = new OperationExecutor({
      operations: { "admin.saveNote": makeStaffNoteCommand() },
      auth: { resolveActor: () => null },
    });

    const outcome = await executor.execute({
      operationName: "admin.saveNote",
      input: { note: "hi" },
    });

    expect(outcome).toEqual({ status: 401, body: { ok: false, error: "unauthenticated" } });
  });

  it("returns forbidden (403) when actor role does not match operation access", async () => {
    const executor = new OperationExecutor({
      operations: { "admin.saveNote": makeStaffNoteCommand() },
      auth: {
        resolveActor: (call) =>
          call.headers?.authorization === "Bearer customer"
            ? { id: "cust_1", role: "customer" }
            : null,
      },
    });

    const outcome = await executor.execute({
      operationName: "admin.saveNote",
      input: { note: "hi" },
      headers: { authorization: "Bearer customer" },
    });

    expect(outcome).toEqual({ status: 403, body: { ok: false, error: "forbidden" } });
  });

  it("executes operation and returns 200 when actor role matches", async () => {
    const executor = new OperationExecutor({
      operations: { "admin.saveNote": makeStaffNoteCommand() },
      auth: {
        resolveActor: (call) =>
          call.headers?.authorization === "Bearer staff"
            ? { id: "staff_1", role: "staff" }
            : null,
      },
    });

    const outcome = await executor.execute({
      operationName: "admin.saveNote",
      input: { note: "hi" },
      headers: { authorization: "Bearer staff" },
    });

    expect(outcome).toEqual({ status: 200, body: { ok: true, data: { saved: true } } });
  });

  it("returns declared error (422) when command calls fail.<error>()", async () => {
    const CartViews = readPort<{ countItems(cartId: string): Promise<number> }>("cartViews");
    const executor = new OperationExecutor({
      operations: { "ordering.placeOrder": makePlaceOrderCommand(CartViews) },
      adapters: [adapter(CartViews, { countItems: async () => 0 })],
    });

    const outcome = await executor.execute({
      operationName: "ordering.placeOrder",
      input: { cartId: "empty" },
      actor: { id: "cust_1", role: "customer" },
    });

    expect(outcome).toEqual({
      status: 422,
      body: { ok: false, error: "emptyCart", data: { cartId: "empty" } },
    });
  });

  it("wraps command execution in TransactionPort and returns 200 on ok()", async () => {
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
      operationName: "ordering.placeOrder",
      input: { cartId: "full" },
      actor: { id: "cust_1", role: "customer" },
    });

    expect(outcome).toEqual({
      status: 200,
      body: { ok: true, data: { orderId: "ord_full", itemCount: 3 } },
    });
    expect(txCalls).toEqual(["begin", "commit"]);
  });

  it("skips TransactionPort when executing a query", async () => {
    const ping = query({
      access: "public",
      input: t.object({}),
      output: t.object({ pong: t.boolean() }),
      errors: {},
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

    const outcome = await executor.execute({ operationName: "health.ping", input: {} });

    expect(outcome).toEqual({ status: 200, body: { ok: true, data: { pong: true } } });
    expect(txCalls).toEqual([]);
  });

  it("maps invalid operation output to internal (500) without becoming 200", async () => {
    const badOutputOp = query({
      access: "public",
      input: t.object({}),
      output: t.object({ count: t.int().min(1) }),
      errors: {},
      uses: {},
      run: ({ ok }) => ok({ count: 0 }),
      examples: [{ name: "valid", input: {}, actor: null, expect: { output: { count: 1 } } }],
    });

    const executor = new OperationExecutor({ operations: { "test.badOutput": badOutputOp } });

    const outcome = await executor.execute({ operationName: "test.badOutput", input: {} });

    expect(outcome).toEqual({ status: 500, body: { ok: false, error: "internal" } });
  });

  it("maps undeclared error results to internal (500)", async () => {
    const undeclaredErrOp = query({
      access: "public",
      input: t.object({}),
      output: t.object({ ok: t.boolean() }),
      errors: {},
      uses: {},
      run: () => err("secretFailure", { detail: "internal" }) as never,
      examples: [{ name: "valid", input: {}, actor: null, expect: { output: { ok: true } } }],
    });

    const executor = new OperationExecutor({ operations: { "test.undeclared": undeclaredErrOp } });

    const outcome = await executor.execute({ operationName: "test.undeclared", input: {} });

    expect(outcome).toEqual({ status: 500, body: { ok: false, error: "internal" } });
  });

  it("maps invalid declared-error payload to internal (500)", async () => {
    const badErrPayloadOp = query({
      access: "public",
      input: t.object({}),
      output: t.object({ ok: t.boolean() }),
      errors: { invalidState: t.object({ code: t.int().min(100) }) },
      uses: {},
      run: () => err("invalidState", { code: 1 }) as never,
      examples: [
        { name: "err", input: {}, actor: null, expect: { error: "invalidState", data: { code: 100 } } },
      ],
    });

    const executor = new OperationExecutor({ operations: { "test.badErr": badErrPayloadOp } });

    const outcome = await executor.execute({ operationName: "test.badErr", input: {} });

    expect(outcome).toEqual({ status: 500, body: { ok: false, error: "internal" } });
  });

  it("rolls back the transaction and reports the error when command output is invalid", async () => {
    const saveNote = command({
      access: "public",
      input: t.object({}),
      output: t.object({ count: t.int().min(1) }),
      errors: {},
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

    const outcome = await executor.execute({ operationName: "notes.save", input: {} });

    expect(outcome.status).toBe(500);
    expect(transactionLog).toEqual(["rollback"]);
    expect(reportedErrors).toEqual([
      expect.objectContaining({
        message: expect.stringContaining("Output does not match its schema: count:"),
      }),
    ]);
  });

  it("maps unexpected exceptions to internal (500) without leaking error details", async () => {
    const throwingOp = command({
      access: "public",
      input: t.object({}),
      output: t.object({}),
      errors: {},
      uses: {},
      run: () => {
        throw new Error("DB password leaked: secret123");
      },
      examples: [{ name: "valid", input: {}, actor: null, expect: { output: {} } }],
    });

    const executor = new OperationExecutor({ operations: { "test.throwing": throwingOp } });

    const outcome = await executor.execute({ operationName: "test.throwing", input: {} });

    expect(outcome).toEqual({ status: 500, body: { ok: false, error: "internal" } });
    expect(JSON.stringify(outcome)).not.toContain("secret123");
  });

  it("throws at construction when an operation port lacks a matching adapter", () => {
    const CartViews = readPort<{ countItems(cartId: string): Promise<number> }>("cartViews");
    const countCart = query({
      access: "public",
      input: t.object({ cartId: t.string() }),
      output: t.object({ count: t.int() }),
      errors: {},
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
      input: t.object({}),
      output: t.object({}),
      errors: {},
      uses: {},
      run: () => {
        throw boom;
      },
      examples: [{ name: "valid", input: {}, actor: null, expect: { output: {} } }],
    });

    const recorded: Array<{ error: unknown; operationName: string }> = [];
    const executor = new OperationExecutor({
      operations: { "test.throwing": throwingOp },
      onError(error, call) {
        recorded.push({ error, operationName: call.operationName });
      },
    });

    const outcome = await executor.execute({ operationName: "test.throwing", input: {} });

    expect(outcome).toEqual({ status: 500, body: { ok: false, error: "internal" } });
    expect(recorded).toEqual([{ error: boom, operationName: "test.throwing" }]);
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
        input: t.object({ id: t.string() }),
        output: t.object({ ok: t.boolean() }),
        errors: {},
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
});
