import { describe, expect, it } from "vitest";
import { command, query } from "../application/operation";
import { port, readPort } from "../application/ports";
import { defineRoles } from "../application/roles";
import { t } from "../schema/t";
import { runExamples } from "./run-examples";

const roles = defineRoles("customer", "staff");

const OrderStore = port<{
  save(orderId: string, total: number): Promise<void>;
}>("orderStore");

const OrderViews = readPort<{
  findTotal(orderId: string): Promise<number | null>;
}>("orderViews");

describe("runExamples", () => {
  it("runs command examples against static and function-based given fakes", async () => {
    const placeOrder = command({
      access: roles.any("customer"),
      input: t.object({ orderId: t.string(), discount: t.int() }),
      output: t.object({ orderId: t.string(), charged: t.int() }),
      errors: {
        notFound: t.object({ orderId: t.string() }),
      },
      uses: { store: OrderStore, views: OrderViews },
      async run({ input, uses, ok, fail }) {
        const subtotal = await uses.views.findTotal(input.orderId);
        if (subtotal === null) {
          return fail.notFound({ orderId: input.orderId });
        }
        const charged = subtotal - input.discount;
        await uses.store.save(input.orderId, charged);
        return ok({ orderId: input.orderId, charged });
      },
      examples: [
        {
          name: "applies discount with static fakes",
          input: { orderId: "ord_1", discount: 5 },
          actor: { id: "cust_1", role: "customer" },
          given: {
            views: { findTotal: 25 },
            store: { save: undefined },
          },
          expect: { output: { orderId: "ord_1", charged: 20 } },
        },
        {
          name: "fails when order is missing using function fake",
          input: { orderId: "ord_missing", discount: 5 },
          actor: { id: "cust_1", role: "customer" },
          given: {
            views: { findTotal: async () => null },
          },
          expect: { error: "notFound", data: { orderId: "ord_missing" } },
        },
      ],
    });

    const result = await runExamples({ "ordering.placeOrder": placeOrder });

    expect(result).toEqual({
      ok: true,
      total: 2,
      passed: 2,
      failed: 0,
      failures: [],
    });
  });

  it("runs query examples from a Map of operations", async () => {
    const getOrderTotal = query({
      access: "public",
      input: t.object({ orderId: t.string() }),
      output: t.object({ total: t.int() }),
      errors: {
        missing: t.object({ orderId: t.string() }),
      },
      uses: { views: OrderViews },
      async run({ input, uses, ok, fail }) {
        const total = await uses.views.findTotal(input.orderId);
        if (total === null) {
          return fail.missing({ orderId: input.orderId });
        }
        return ok({ total });
      },
      examples: [
        {
          name: "returns total from function stub",
          input: { orderId: "ord_2" },
          actor: null,
          given: {
            views: {
              findTotal: async (orderId) => (orderId === "ord_2" ? 42 : null),
            },
          },
          expect: { output: { total: 42 } },
        },
      ],
    });

    const result = await runExamples(new Map([["ordering.getOrderTotal", getOrderTotal]]));

    expect(result).toEqual({
      ok: true,
      total: 1,
      passed: 1,
      failed: 0,
      failures: [],
    });
  });

  it("reports output mismatch with operation name and example name", async () => {
    const doubleValue = query({
      access: roles.any("staff"),
      input: t.object({ value: t.int() }),
      output: t.object({ doubled: t.int() }),
      errors: {},
      uses: {},
      run: ({ input, ok }) => ok({ doubled: input.value * 2 }),
      examples: [
        {
          name: "wrong expected output",
          input: { value: 3 },
          actor: { id: "staff_1", role: "staff" },
          expect: { output: { doubled: 99 } },
        },
      ],
    });

    const result = await runExamples({ "math.double": doubleValue });

    expect(result.ok).toBe(false);
    expect(result.failed).toBe(1);
    expect(result.failures[0]).toMatchObject({
      operationName: "math.double",
      exampleName: "wrong expected output",
    });
    expect(result.failures[0]?.message).toContain("math.double");
    expect(result.failures[0]?.message).toContain("wrong expected output");
  });

  it("reports error name mismatch with operation name and example name", async () => {
    const doublePositive = query({
      access: roles.any("staff"),
      input: t.object({ value: t.int() }),
      output: t.object({ doubled: t.int() }),
      errors: {
        tooSmall: t.object({ value: t.int() }),
      },
      uses: {},
      run({ input, ok, fail }) {
        if (input.value < 0) {
          return fail.tooSmall({ value: input.value });
        }
        return ok({ doubled: input.value * 2 });
      },
      examples: [
        {
          name: "wrong expected error",
          input: { value: -1 },
          actor: { id: "staff_1", role: "staff" },
          expect: { error: "forbidden" },
        },
      ],
    });

    const result = await runExamples({ "math.double": doublePositive });

    expect(result.ok).toBe(false);
    expect(result.failed).toBe(1);
    expect(result.failures[0]).toMatchObject({
      operationName: "math.double",
      exampleName: "wrong expected error",
    });
    expect(result.failures[0]?.message).toContain("math.double");
    expect(result.failures[0]?.message).toContain("wrong expected error");
  });

  it("reports error data mismatch when expect.data does not match", async () => {
    const failWithId = query({
      access: "public",
      input: t.object({ id: t.string() }),
      output: t.object({ ok: t.boolean() }),
      errors: {
        missing: t.object({ id: t.string() }),
      },
      uses: {},
      run: ({ input, fail }) => fail.missing({ id: input.id }),
      examples: [
        {
          name: "wrong error data",
          input: { id: "actual_id" },
          actor: null,
          expect: { error: "missing", data: { id: "other_id" } },
        },
      ],
    });

    const result = await runExamples({ "items.get": failWithId });

    expect(result.ok).toBe(false);
    expect(result.failed).toBe(1);
    expect(result.failures[0]?.message).toContain("actual_id");
    expect(result.failures[0]?.message).toContain("other_id");
  });

  it("reports descriptive unstubbed method error on a full port without .pick()", async () => {
    const getTotal = query({
      access: "public",
      input: t.object({ orderId: t.string() }),
      output: t.object({ total: t.int() }),
      errors: {},
      uses: { views: OrderViews },
      async run({ input, uses, ok }) {
        const total = await uses.views.findTotal(input.orderId);
        return ok({ total: total ?? 0 });
      },
      examples: [
        {
          name: "missing stub",
          input: { orderId: "ord_1" },
          actor: null,
          expect: { output: { total: 0 } },
        },
      ],
    });

    const result = await runExamples({ "ordering.getTotal": getTotal });

    expect(result.ok).toBe(false);
    expect(result.failures[0]?.message).toContain("called unstubbed method");
    expect(result.failures[0]?.message).toContain("views.findTotal");
  });

  it("reports descriptive unstubbed method error on a .pick()ed port", async () => {
    const FindTotalOnly = OrderViews.pick("findTotal");
    const getTotal = query({
      access: "public",
      input: t.object({ orderId: t.string() }),
      output: t.object({ total: t.int() }),
      errors: {},
      uses: { views: FindTotalOnly },
      async run({ input, uses, ok }) {
        const total = await uses.views.findTotal(input.orderId);
        return ok({ total: total ?? 0 });
      },
      examples: [
        {
          name: "missing picked stub",
          input: { orderId: "ord_1" },
          actor: null,
          expect: { output: { total: 0 } },
        },
      ],
    });

    const result = await runExamples({ "ordering.getTotal": getTotal });

    expect(result.ok).toBe(false);
    expect(result.failures[0]?.message).toContain("called unstubbed method");
    expect(result.failures[0]?.message).toContain("views.findTotal");
  });
});
