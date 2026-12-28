import { describe, expect, it } from "vitest";
import { saga, type SagaExample } from "../application/sagas/saga";
import { step } from "../application/sagas/step";
import { writePort } from "../application/ports/ports";
import { event } from "../domain/events/event";
import { t } from "../schema/t";
import { runExamples } from "./run-examples";

const OrderPlaced = event("OrderPlaced", t.object({ orderId: t.string() }));
const PaymentTaken = event("PaymentTaken", t.object({ orderId: t.string(), paymentId: t.string() }));
const PaymentRefunded = event("PaymentRefunded", t.object({ orderId: t.string() }));

const Stock = writePort<{
  reserve(orderId: string): Promise<boolean>;
  release(orderId: string): Promise<void>;
}>("Stock");

const OrderState = t.object({ id: t.string(), paymentId: t.optional(t.string()) });

const reserveStock = step("reserveStock", {
  state: OrderState,
  errors: { outOfStock: t.void() },
  uses: { stock: Stock },
  async run({ state, uses, ok, fail }) {
    const reserved = await uses.stock.reserve(state.id);
    if (!reserved) return fail.outOfStock();
    return ok();
  },
  undo: ({ state, uses }) => uses.stock.release(state.id),
});

const takePayment = step("takePayment", {
  state: OrderState,
  errors: {},
  uses: {},
  run: ({ ok }) => ok(),
  waitFor: (when) => [
    when(PaymentTaken, {
      id: ({ orderId }) => orderId,
      run: ({ event: { payload }, ok }) => ok({ paymentId: payload.paymentId }),
    }),
  ],
  timeout: { hours: 1 },
  undo: "none",
});

type Steps = readonly [typeof reserveStock, typeof takePayment];
type Example = SagaExample<{ orderId: string }, { id: string; paymentId?: string }, Steps, object>;

const start = { orderId: "ord_1" };
const paymentTaken = PaymentTaken.create({ orderId: "ord_1", paymentId: "pay_1" });
const stock = { reserve: true, release: undefined };

describe("runExamples() with sagas", () => {
  it.each<Omit<Example, "name">>([
    {
      start,
      given: { stock },
      events: [paymentTaken],
      expect: { state: { id: "ord_1", paymentId: "pay_1" } },
    },
    { start, given: { stock }, expect: { error: "timedOut", undone: ["reserveStock"] } },
    { start, given: { stock: { reserve: false } }, expect: { error: "outOfStock", undone: [] } },
  ])("passes an example that expects $expect", async (example) => {
    const result = await runExample(example);

    expect(result.failures).toEqual([]);
    expect(result.passed).toBe(1);
  });

  it.each<Omit<Example, "name"> & { readonly message: string }>([
    {
      message: 'expected state {"id":"ord_1"}, but step "takePayment" failed with "timedOut"',
      start,
      given: { stock },
      expect: { state: { id: "ord_1" } },
    },
    {
      message: 'expected error "outOfStock", but got "timedOut"',
      start,
      given: { stock },
      expect: { error: "outOfStock", undone: [] },
    },
    {
      message: 'expected undone steps [], but got ["reserveStock"]',
      start,
      given: { stock },
      expect: { error: "timedOut", undone: [] },
    },
    {
      message: 'called unstubbed method "stock.release"',
      start,
      given: { stock: { reserve: true } },
      expect: { error: "timedOut", undone: ["reserveStock"] },
    },
    {
      message: 'no step waits for the event "PaymentRefunded"',
      start,
      given: { stock },
      events: [PaymentRefunded.create({ orderId: "ord_1" })],
      expect: { error: "timedOut", undone: ["reserveStock"] },
    },
    {
      message: "has an event that belongs to another saga",
      start,
      given: { stock },
      events: [PaymentTaken.create({ orderId: "ord_2", paymentId: "pay_1" })],
      expect: { error: "timedOut", undone: ["reserveStock"] },
    },
  ])("reports: $message", async ({ message, ...example }) => {
    const result = await runExample(example);

    expect(result.failures[0]?.message).toContain(message);
  });

  it("lists the errors of steps that no example expects", async () => {
    const result = await runExample({
      start,
      given: { stock },
      expect: { error: "timedOut", undone: ["reserveStock"] },
    });

    expect(result.uncoveredErrors).toEqual([
      { operationName: "orders.fulfilOrder", error: "outOfStock" },
    ]);
  });

  function runExample(example: Omit<Example, "name">) {
    const fulfilOrder = saga({
      on: OrderPlaced,
      state: OrderState,
      initialState: ({ orderId }) => ({ id: orderId }),
      steps: [reserveStock, takePayment],
      uses: {},
      examples: [{ name: "example", ...example }],
    });
    return runExamples({ "orders.fulfilOrder": fulfilOrder });
  }
});
