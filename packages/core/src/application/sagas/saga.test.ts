import { describe, expect, expectTypeOf, it } from "vitest";
import { event } from "../../domain/events/event";
import { ok } from "../../domain/results/result";
import { t } from "../../schema/t";
import { writePort } from "../ports/ports";
import { saga } from "./saga";
import { step } from "./step";

const OrderPlaced = event("OrderPlaced", t.object({ orderId: t.string(), total: t.int() }));
const PaymentTaken = event("PaymentTaken", t.object({ orderId: t.string(), paymentId: t.string() }));
const PaymentDeclined = event("PaymentDeclined", t.object({ orderId: t.string() }));

const Stock = writePort<{
  reserve(orderId: string): Promise<boolean>;
  release(orderId: string): Promise<void>;
}>("Stock");
const Payments = writePort<{ requestCharge(orderId: string, total: number): Promise<void> }>(
  "Payments",
);

const OrderState = t.object({
  id: t.string(),
  total: t.int(),
  paymentId: t.optional(t.string()),
});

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

const chargeCard = step("chargeCard", {
  state: OrderState,
  errors: { cardDeclined: t.object({ reason: t.string() }) },
  uses: { payments: Payments },
  async run({ state, uses, ok }) {
    await uses.payments.requestCharge(state.id, state.total);
    return ok();
  },
  waitFor: (when) => [
    when(PaymentTaken, {
      id: ({ orderId }) => orderId,
      run: ({ event: { payload }, ok }) => ok({ paymentId: payload.paymentId }),
    }),
    when(PaymentDeclined, {
      id: ({ orderId }) => orderId,
      run: ({ fail }) => fail.cardDeclined({ reason: "limit" }),
    }),
  ],
  timeout: { hours: 24 },
  undo: "none",
});

describe("saga() and step()", () => {
  it("types the handlers, the port stubs, and the expectations", () => {
    step("typed", {
      state: OrderState,
      errors: { declined: t.void() },
      uses: { stock: Stock },
      run({ state, ok }) {
        expectTypeOf(state.total).toEqualTypeOf<number>();
        // @ts-expect-error `total` is a number.
        return ok({ total: "5" });
      },
      waitFor: (when) => [
        when(PaymentTaken, {
          id: ({ orderId }) => orderId,
          run({ event: { payload }, state, fail }) {
            expectTypeOf(payload.paymentId).toEqualTypeOf<string>();
            expectTypeOf(state.total).toEqualTypeOf<number>();
            // @ts-expect-error The step does not declare this error.
            void (() => fail.unknown());
            return fail.declined();
          },
        }),
      ],
      timeout: { minutes: 5 },
      undo: "none",
    });

    const definition = saga({
      on: OrderPlaced,
      state: OrderState,
      initialState: ({ orderId, total }) => ({ id: orderId, total }),
      steps: [reserveStock, chargeCard],
      uses: {},
      examples: [
        {
          name: "undoes the reservation",
          start: { orderId: "ord_1", total: 5 },
          given: { stock: { reserve: true, release: undefined }, payments: { requestCharge: undefined } },
          expect: { error: "cardDeclined", undone: ["reserveStock"] },
        },
        {
          name: "typos",
          start: { orderId: "ord_1", total: 5 },
          // @ts-expect-error No step has this port.
          given: { stok: {} },
          // @ts-expect-error No step has this error or name.
          expect: { error: "cardDeclin", undone: ["reserveStok"] },
        },
      ],
    });

    expect(Object.keys(definition.errors)).toEqual(["outOfStock", "cardDeclined"]);
  });

  it.each([
    { reason: "at least one step", steps: [] },
    { reason: 'more than one step "reserveStock"', steps: [reserveStock, reserveStock] },
    { reason: "same state schema", steps: [createStep({ state: t.object({ id: t.string() }) })] },
    { reason: 'reserved error "timedOut"', steps: [createStep({ errors: { timedOut: t.void() } })] },
    {
      reason: 'event "PaymentTaken" more than once',
      steps: [chargeCard, { ...chargeCard, name: "chargeAgain" }],
    },
  ])("rejects a saga because of $reason", ({ reason, steps }) => {
    expect(() =>
      saga({
        on: OrderPlaced,
        state: OrderState,
        initialState: ({ orderId, total }) => ({ id: orderId, total }),
        steps: steps as never,
        uses: {},
        examples: [{ name: "never runs", start: { orderId: "ord_1", total: 5 }, expect: {} as never }],
      }),
    ).toThrow(reason);
  });

  it.each([
    { reason: "requires undo", config: { undo: undefined } },
    { reason: "requires a timeout", config: { waitFor: () => chargeCard.waitFor } },
    {
      reason: "requires a timeout",
      config: { waitFor: () => chargeCard.waitFor, timeout: { hours: 0 } },
    },
  ])("rejects a step that $reason, given $config", ({ reason, config }) => {
    expect(() => createStep(config)).toThrow(reason);
  });

  function createStep(config: object) {
    return step("custom", {
      state: OrderState,
      errors: {},
      uses: {},
      run: () => ok(undefined),
      undo: "none",
      ...config,
    } as never);
  }
});
