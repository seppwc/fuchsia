import { describe, expect, it } from "vitest";
import { command, query, type ExampleExpect } from "../application/operations/operation";
import { writePort, readPort } from "../application/ports/ports";
import { repository } from "../application/ports/repository";
import { defineRoles } from "../application/access/roles";
import { aggregate } from "../domain/aggregates/aggregate";
import { event } from "../domain/events/event";
import { t } from "../schema/t";
import { runExamples } from "./run-examples";

const roles = defineRoles("customer", "staff");

const OrderStore = writePort<{
  save(orderId: string, total: number): Promise<void>;
}>("orderStore");

const OrderViews = readPort<{
  findTotal(orderId: string): Promise<number | null>;
}>("orderViews");

const CounterRaised = event("CounterRaised", t.object({ id: t.string() }));

const Counter = aggregate("Counter", {
  state: t.object({ id: t.string(), total: t.int() }),
  errors: {},
  actions: {
    raise({ state, emit }) {
      emit(CounterRaised.create({ id: state.id }));
      return { ...state, total: state.total + 1 };
    },
  },
});

const Counters = repository(Counter);

describe("runExamples", () => {
  it("runs command examples against static and function-based given fakes", async () => {
    const placeOrder = command({
      access: roles.any("customer"),
      schema: {
        input: t.object({ orderId: t.string(), discount: t.int() }),
        output: t.object({ orderId: t.string(), charged: t.int() }),
        errors: {
          orderMissing: t.object({ orderId: t.string() }),
        },
      },
      uses: { store: OrderStore, views: OrderViews },
      async run({ input, uses, ok, fail }) {
        const subtotal = await uses.views.findTotal(input.orderId);
        if (subtotal === null) {
          return fail.orderMissing({ orderId: input.orderId });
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
          expect: { error: "orderMissing", data: { orderId: "ord_missing" } },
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
      uncoveredErrors: [],
    });
  });

  it("passes typed function stubs the arguments of the call", async () => {
    const getOrderTotal = query({
      access: "public",
      schema: {
        input: t.object({ orderId: t.string() }),
        output: t.object({ total: t.int() }),
        errors: {
          missing: t.object({ orderId: t.string() }),
        },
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
        {
          name: "fails for an unknown order",
          input: { orderId: "ord_3" },
          given: {
            views: {
              findTotal: async (orderId) => (orderId === "ord_2" ? 42 : null),
            },
          },
          expect: { error: "missing" },
        },
      ],
    });

    const result = await runExamples({ "ordering.getOrderTotal": getOrderTotal });

    expect(result).toEqual({
      ok: true,
      total: 2,
      passed: 2,
      failed: 0,
      failures: [],
      uncoveredErrors: [],
    });
  });

  it("reports output mismatch with operation name and example name", async () => {
    const doubleValue = query({
      access: roles.any("staff"),
      schema: {
        input: t.object({ value: t.int() }),
        output: t.object({ doubled: t.int() }),
        errors: {},
      },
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
      schema: {
        input: t.object({ value: t.int() }),
        output: t.object({ doubled: t.int() }),
        errors: {
          tooSmall: t.object({ value: t.int() }),
        },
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
      schema: {
        input: t.object({ id: t.string() }),
        output: t.object({ ok: t.boolean() }),
        errors: {
          missing: t.object({ id: t.string() }),
        },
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
      schema: {
        input: t.object({ orderId: t.string() }),
        output: t.object({ total: t.int() }),
        errors: {},
      },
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
      schema: {
        input: t.object({ orderId: t.string() }),
        output: t.object({ total: t.int() }),
        errors: {},
      },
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

  it("passes when the saved state and events match", async () => {
    const raise = createRaiseCommand({
      output: {},
      saved: { id: "c1", total: 1 },
      events: [CounterRaised.create({ id: "c1" })],
    });

    const result = await runExamples({ "counting.raise": raise });

    expect(result.failures).toEqual([]);
  });

  it("gives each example its own copy of a shared aggregate", async () => {
    const counter = Counter.rehydrate({ id: "c1", total: 0 }, 1);
    const expected = {
      output: {},
      saved: { id: "c1", total: 1 },
      events: [CounterRaised.create({ id: "c1" })],
    };
    const raiseStored = command({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({}),
        errors: { missing: t.object({}) },
      },
      uses: { counters: Counters },
      async run({ uses, ok, fail }) {
        const stored = await uses.counters.get("c1");
        if (!stored) return fail.missing({});
        stored.raise();
        await uses.counters.save(stored);
        return ok({});
      },
      examples: [
        { name: "fixed", input: {}, given: { counters: { get: counter } }, expect: expected },
        {
          name: "function",
          input: {},
          given: { counters: { get: async () => counter } },
          expect: expected,
        },
      ],
    });

    const result = await runExamples({ "counting.raiseStored": raiseStored });

    expect(result.failures).toEqual([]);
    expect(counter.state.total).toBe(0);
  });

  it.each([
    {
      problem: "the saved state differs",
      expected: { output: {}, saved: { id: "c1", total: 5 } },
      message: 'expected saved state {"id":"c1","total":5}',
    },
    {
      problem: "an emitted event is not listed",
      expected: { output: {}, saved: { id: "c1", total: 1 } },
      message: "expected events []",
    },
    {
      problem: "the save is not described",
      expected: { output: {} },
      message: "must declare expect.saved",
    },
  ])("fails when $problem", async ({ expected, message }) => {
    const raise = createRaiseCommand(expected);

    const result = await runExamples({ "counting.raise": raise });

    expect(result.failures[0]?.message).toContain(message);
  });

  it("reports declared errors that no example expects", async () => {
    const getOrder = query({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({}),
        errors: { missing: t.object({}) },
      },
      uses: {},
      run: ({ ok }) => ok({}),
      examples: [{ name: "finds it", input: {}, expect: { output: {} } }],
    });

    const result = await runExamples({ "ordering.getOrder": getOrder });

    expect(result.uncoveredErrors).toEqual([
      { operationName: "ordering.getOrder", error: "missing" },
    ]);
  });

  it("fails when a command saves before returning an error", async () => {
    const saveThenFail = command({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({}),
        errors: { rejected: t.object({}) },
      },
      uses: { counters: Counters },
      async run({ uses, fail }) {
        await uses.counters.save(Counter.create({ id: "c1", total: 0 }));
        return fail.rejected({});
      },
      examples: [{ name: "is rejected", input: {}, expect: { error: "rejected" } }],
    });

    const result = await runExamples({ "counting.saveThenFail": saveThenFail });

    expect(result.failures[0]?.message).toContain("saved an aggregate before failing");
  });

  function createRaiseCommand(
    expected: ExampleExpect<Record<never, never>, Record<never, never>, { counters: typeof Counters }>,
  ) {
    return command({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({}),
        errors: {},
      },
      uses: { counters: Counters },
      async run({ uses, ok }) {
        const counter = Counter.create({ id: "c1", total: 0 });
        counter.raise();
        await uses.counters.save(counter);
        return ok({});
      },
      examples: [{ name: "raises", input: {}, expect: expected }],
    });
  }
});
