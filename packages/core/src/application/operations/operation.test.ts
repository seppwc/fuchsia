import { describe, expect, expectTypeOf, it } from "vitest";
import { ok, type Ok } from "../../domain/results/result";
import { t } from "../../schema/t";
import { guard } from "../access/guard";
import { command, query } from "./operation";
import { evaluateOperationAccess } from "../access/access";
import { writePort, readPort } from "../ports/ports";
import { defineRoles } from "../access/roles";

interface OrderViewMethods {
  forCustomer(customerId: string): Promise<{ orderId: string; status: string }[]>;
}

interface OrderWriteMethods {
  saveOrder(orderId: string): Promise<void>;
}

const roles = defineRoles("customer", "staff");
const OrderViews = readPort<OrderViewMethods>("orderViews");
const OrderStore = writePort<OrderWriteMethods>("orderStore");

describe("command and query operations", () => {
  it("creates a frozen command definition with typed ok() and fail() returns", async () => {
    const placeOrder = command({
      access: roles.any("customer"),
      schema: {
        input: t.object({ orderId: t.id("order") }),
        output: t.object({ orderId: t.id("order") }),
        errors: {
          alreadyPlaced: t.object({ orderId: t.string() }),
        },
      },
      uses: { store: OrderStore, views: OrderViews },
      async run({ input, ok: succeed, fail }) {
        if (input.orderId === "taken") {
          return fail.alreadyPlaced({ orderId: input.orderId });
        }
        return succeed({ orderId: input.orderId });
      },
      examples: [
        {
          name: "places order",
          input: { orderId: "ord_1" as never },
          actor: { id: "cust_1", role: "customer" },
          given: {
            store: { saveOrder: undefined },
            views: { forCustomer: [] },
          },
          expect: { output: { orderId: "ord_1" as never } },
        },
      ],
    });

    const result = await placeOrder.run({
      input: { orderId: "ord_1" as never },
      actor: { id: "cust_1", role: "customer" },
      resource: undefined,
      uses: {
        store: { saveOrder: async () => {} },
        views: { forCustomer: async () => [] },
      },
      ok,
      fail: Object.assign(
        () => {
          throw new Error("unused");
        },
        {
          alreadyPlaced: (data: { orderId: string }) => ({
            ok: false as const,
            error: "alreadyPlaced" as const,
            data,
          }),
        },
      ),
    });

    expect(Object.isFrozen(placeOrder)).toBe(true);
    expect(placeOrder.kind).toBe("command");
    expectTypeOf(placeOrder.kind).toEqualTypeOf<"command">();
    expect(result).toEqual({ ok: true, value: { orderId: "ord_1" } });
  });

  it("creates a frozen query definition with readPort uses", () => {
    const listOrders = query({
      access: "public",
      schema: {
        input: t.object({ customerId: t.string() }),
        output: t.array(t.object({ orderId: t.string(), status: t.string() })),
        errors: {},
      },
      uses: { views: OrderViews },
      async run({ input, uses, ok: succeed }) {
        const rows = await uses.views.forCustomer(input.customerId);
        return succeed(rows);
      },
      examples: [
        {
          name: "empty list",
          input: { customerId: "cust_1" },
          actor: null,
          given: {
            views: { forCustomer: async () => [] },
          },
          expect: { output: [] },
        },
      ],
    });

    expect(Object.isFrozen(listOrders)).toBe(true);
    expect(listOrders.kind).toBe("query");
    expectTypeOf(listOrders.kind).toEqualTypeOf<"query">();
  });

  it("rejects write ports on query() at compile time and runtime", () => {
    expect(() =>
      query({
        access: roles.any("customer"),
        schema: {
          input: t.object({}),
          output: t.object({ id: t.string() }),
          errors: {},
        },
        // @ts-expect-error write ports are forbidden on query()
        uses: { store: OrderStore },
        run: ({ ok: succeed }) => succeed({ id: "1" }),
        examples: [
          {
            name: "example",
            input: {},
            actor: { id: "cust_1", role: "customer" },
            expect: { output: { id: "1" } },
          },
        ],
      }),
    ).toThrow(/readPort/i);
  });

  it("rejects unbranded one-liner returns in run() via @ts-expect-error", () => {
    const badQuery = query({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.array(t.object({ orderId: t.string(), status: t.string() })),
        errors: {},
      },
      uses: { views: OrderViews },
      // @ts-expect-error unbranded one-liner return is forbidden; must return ok(...) or fail.<err>(...)
      run: ({ uses }) => uses.views.forCustomer("cust_1"),
      examples: [
        {
          name: "example",
          input: {},
          actor: null,
          expect: { output: [] },
        },
      ],
    });

    expect(badQuery.kind).toBe("query");
  });

  it("rejects undeclared fail keys and wrong ok() output shapes via @ts-expect-error", () => {
    const op = command({
      access: "public",
      schema: {
        input: t.object({ id: t.string() }),
        output: t.object({ id: t.string() }),
        errors: { notReady: t.object({ reason: t.string() }) },
      },
      uses: {},
      run: ({ ok: succeed, fail }) => {
        if (Math.random() < 0) {
          // @ts-expect-error undeclared error key on fail
          return fail.missingError({ reason: "nope" });
        }
        // @ts-expect-error wrong output shape passed to ok()
        return succeed({ wrong: 123 });
      },
      examples: [
        {
          name: "example",
          input: { id: "1" },
          actor: null,
          expect: { output: { id: "1" } },
        },
      ],
    });

    expect(op.kind).toBe("command");
  });

  it("throws when command() is given an empty examples array", () => {
    expect(() =>
      command({
        access: roles.any("staff"),
        schema: {
          input: t.object({}),
          output: t.object({}),
          errors: {},
        },
        uses: {},
        run: ({ ok: succeed }) => succeed({}),
        examples: [],
      }),
    ).toThrow(/example/i);
  });

  it("throws when an operation declares an error the framework reports itself", () => {
    expect(() =>
      query({
        access: "public",
        schema: {
          input: t.object({}),
          output: t.object({}),
          errors: { notFound: t.object({}) },
        },
        uses: {},
        run: ({ ok: succeed }) => succeed({}),
        examples: [{ name: "finds it", input: {}, expect: { output: {} } }],
      }),
    ).toThrow('error "notFound" is reserved');
  });

  it("throws when an example has a blank name", () => {
    expect(() =>
      query({
        access: "public",
        schema: {
          input: t.object({}),
          output: t.object({}),
          errors: {},
        },
        uses: {},
        run: ({ ok: succeed }) => succeed({}),
        examples: [
          {
            name: "   ",
            input: {},
            actor: null,
            expect: { output: {} },
          },
        ],
      }),
    ).toThrow(/example.*name/i);
  });

  describe("evaluateOperationAccess()", () => {
    it.each([
      {
        label: "allows public access with null actor",
        access: "public" as const,
        actor: null,
        expected: { allowed: true },
      },
      {
        label: "denies RoleSet with unauthenticated when actor is null",
        access: roles.any("staff"),
        actor: null,
        expected: { allowed: false, reason: "unauthenticated" },
      },
      {
        label: "denies RoleSet with forbidden when actor role does not match",
        access: roles.any("staff"),
        actor: { id: "cust_1", role: "customer" },
        expected: { allowed: false, reason: "forbidden" },
      },
      {
        label: "allows RoleSet when actor role matches",
        access: roles.any("staff"),
        actor: { id: "staff_1", role: "staff" },
        expected: { allowed: true },
      },
    ])("$label", ({ access, actor, expected }) => {
      expect(evaluateOperationAccess(access, actor)).toEqual(expected);
    });

    const customerGuard = guard({
      access: roles.any("customer"),
      input: t.object({ id: t.string() }),
      uses: {},
      check: ({ input }) => input,
    });

    it.each([
      {
        label: "denies guard access with unauthenticated when actor is null",
        actor: null,
        expected: { allowed: false, reason: "unauthenticated" },
      },
      {
        label: "denies guard access with forbidden when actor role does not match",
        actor: { id: "staff_1", role: "staff" },
        expected: { allowed: false, reason: "forbidden" },
      },
      {
        label: "allows guard access when actor role matches",
        actor: { id: "cust_1", role: "customer" },
        expected: { allowed: true },
      },
    ])("$label", ({ actor, expected }) => {
      expect(evaluateOperationAccess(customerGuard, actor)).toEqual(expected);
    });
  });

  it.each([
    ["no schema", undefined, "requires a schema object with input, output, and errors"],
    ["no input", { output: t.void(), errors: {} }, "requires a valid input schema"],
    ["no output", { input: t.void(), errors: {} }, "requires a valid output schema"],
    ["no errors", { input: t.void(), output: t.void() }, "requires an errors object"],
  ])("refuses an operation with %s", (_name, schema, message) => {
    const config = { access: "public", schema, uses: {}, run: () => undefined, examples: [] };

    expect(() => command(config as never)).toThrow(message);
  });

  it("calls queries with GET unless they say POST, and commands always with POST", () => {
    const config = {
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({}),
        errors: {},
      },
      uses: {},
      run: ({ ok }: { ok: (value: object) => Ok<object> }) => ok({}),
      examples: [{ name: "runs", input: {}, expect: { output: {} } }],
    } as const;

    expect(query(config).method).toBe("GET");
    expect(query({ ...config, method: "POST" }).method).toBe("POST");
    expect(command(config).method).toBe("POST");
    // @ts-expect-error only GET and POST are supported
    expect(() => query({ ...config, method: "PUT" })).toThrow('"GET" or "POST"');
  });

  it.each([
    ["an object", t.object({ inner: t.string() })],
    ["null", t.nullable(t.string())],
    ["a union", t.union([t.string(), t.int()])],
    ["an array of objects", t.array(t.object({}))],
  ])("requires POST for a query that takes %s", (_name, filter) => {
    const config = {
      access: "public",
      schema: {
        input: t.object({ page: t.int(), filter }),
        output: t.object({}),
        errors: {},
      },
      uses: {},
      run: ({ ok: succeed }: { ok: (value: object) => Ok<object> }) => succeed({}),
      examples: [{ name: "runs", input: { page: 1, filter: "" }, expect: { output: {} } }],
    } as const;

    expect(() => query(config)).toThrow('cannot take "filter" from a URL');
    expect(query({ ...config, method: "POST" }).method).toBe("POST");
  });

  it.each(["2027-02-30", "June 2027", "2027-06-01T00:00:00Z"])(
    "refuses %s as the sunset of an operation",
    (sunset) => {
      const config = {
        access: "public",
        schema: {
          input: t.object({}),
          output: t.object({}),
          errors: {},
        },
        uses: {},
        sunset,
        run: ({ ok: succeed }: { ok: (value: object) => Ok<object> }) => succeed({}),
        examples: [{ name: "runs", input: {}, expect: { output: {} } }],
      } as const;

      expect(() => command(config)).toThrow('command() requires sunset to be a date');
    },
  );
});
