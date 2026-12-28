import { describe, expect, expectTypeOf, it } from "vitest";
import { t } from "../../schema/t";
import { aggregate } from "../aggregates/aggregate";
import { AggregateValidationError } from "../aggregates/invariants";
import { event } from "../events/event";
import { factory } from "./factory";

const PaymentStarted = event("PaymentStarted", t.object({ paymentId: t.string() }));

const CardPayment = aggregate("CardPayment", {
  state: t.object({ id: t.string(), last4: t.string() }),
  errors: {},
  invariants: [{ check: ({ last4 }) => last4.length === 4, message: "Needs 4 digits." }],
  actions: {},
});

const BankPayment = aggregate("BankPayment", {
  state: t.object({ id: t.string(), iban: t.string() }),
  errors: {},
  actions: {},
});

const PaymentFactory = factory("PaymentFactory", {
  creates: { CardPayment, BankPayment },
  errors: { emptyIban: t.object({ paymentId: t.string() }) },
  methods: {
    byCard({ create, emit }, id: string, last4: string) {
      emit(PaymentStarted.create({ paymentId: id }));
      return create.CardPayment({ id, last4 });
    },
    byBank({ create, fail, emit }, id: string, iban: string) {
      emit(PaymentStarted.create({ paymentId: id }));
      if (iban === "") return fail.emptyIban({ paymentId: id });
      return create.BankPayment({ id, iban });
    },
  },
});

describe("factory()", () => {
  it("creates a different aggregate with each method", () => {
    const card = PaymentFactory.byCard("pay_1", "4242");
    const bank = PaymentFactory.byBank("pay_2", "NL01");

    expect(card).toEqual({
      ok: true,
      value: { state: { id: "pay_1", last4: "4242" }, version: 0 },
    });
    expect(bank).toEqual({ ok: true, value: { state: { id: "pay_2", iban: "NL01" }, version: 0 } });
  });

  it("returns an instance that the aggregate accepts as its own", () => {
    const { value: payment } = PaymentFactory.byCard("pay_1", "4242");

    expect(CardPayment.owns(payment)).toBe(true);
  });

  it("adds emitted events to the new aggregate", () => {
    const { value: payment } = PaymentFactory.byCard("pay_1", "4242");

    expect(CardPayment.drainEvents(payment)).toEqual([
      { type: "PaymentStarted", payload: { paymentId: "pay_1" } },
    ]);
  });

  it("returns a declared failure", () => {
    const result = PaymentFactory.byBank("pay_1", "");

    expect(result).toEqual({ ok: false, error: "emptyIban", data: { paymentId: "pay_1" } });
  });

  it("leaves the invariants to the aggregate", () => {
    expect(() => PaymentFactory.byCard("pay_1", "42")).toThrow(AggregateValidationError);
  });

  it("rejects an aggregate that the method did not create", () => {
    const existing = CardPayment.create({ id: "pay_1", last4: "4242" });
    const ReturningFactory = factory("ReturningFactory", {
      creates: { CardPayment },
      errors: {},
      methods: { reuse: () => existing },
    });

    expect(() => ReturningFactory.reuse()).toThrow(
      'Factory "ReturningFactory" method "reuse" must return a failure, or an aggregate that it made with "create".',
    );
  });

  it.each(["name", "errors"])("rejects a method named %s", (methodName) => {
    const define = () =>
      factory("BadFactory", {
        creates: { CardPayment },
        errors: {},
        methods: { [methodName]: () => CardPayment.create({ id: "pay_1", last4: "4242" }) },
      });

    expect(define).toThrow(`Factory "BadFactory" cannot define reserved method "${methodName}"`);
  });

  it("types a method by what it creates and how it can fail", () => {
    const card = PaymentFactory.byCard("pay_1", "4242");
    const bank = PaymentFactory.byBank("pay_2", "NL01");

    expectTypeOf(card.ok).toEqualTypeOf<true>();
    expectTypeOf(card.value.state.last4).toEqualTypeOf<string>();
    expectTypeOf(bank.ok).toEqualTypeOf<boolean>();
    expectTypeOf<Extract<typeof bank, { ok: false }>["error"]>().toEqualTypeOf<"emptyIban">();
    // @ts-expect-error `last4` is a string.
    expectTypeOf(PaymentFactory.byCard).toBeCallableWith("pay_1", 4242);
  });
});
