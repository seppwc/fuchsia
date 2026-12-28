import { describe, expect, expectTypeOf, it } from "vitest";
import { t, type Infer } from "../../schema/t";
import { aggregate } from "../aggregates/aggregate";
import { value } from "../values/value";
import { strategy, StrategyValidationError } from "./strategy";

const Money = value("Money", t.object({ amountCents: t.int().min(0) }), {
  isAtLeast: ({ value: money }, amountCents: number) => money.amountCents >= amountCents,
});

const ShippingCost = strategy("ShippingCost", {
  input: t.object({ total: Money }),
  output: Money,
  variants: {
    flatRate: () => ({ amountCents: 500 }),
    freeAboveFifty: ({ total }) => ({ amountCents: total.isAtLeast(5000) ? 0 : 500 }),
  },
});

describe("strategy()", () => {
  it("answers the same question differently for each variant", () => {
    const input = { total: { amountCents: 6000 } };

    expect(ShippingCost.flatRate(input)).toEqual({ amountCents: 500 });
    expect(ShippingCost.freeAboveFifty(input)).toEqual({ amountCents: 0 });
  });

  it("uses the variant whose name is stored in an aggregate", () => {
    const Customer = aggregate("Customer", {
      state: t.object({ id: t.string(), shipping: ShippingCost.variant }),
      errors: {},
      actions: {},
    });
    const customer = Customer.rehydrate({ id: "cus_1", shipping: "freeAboveFifty" }, 1);

    const cost = ShippingCost.use(customer.state.shipping, { total: { amountCents: 6000 } });

    expect(cost).toEqual({ amountCents: 0 });
  });

  it("accepts only the names of its variants", () => {
    expect(ShippingCost.variant.parse("flatRate")).toEqual({ ok: true, value: "flatRate" });
    expect(ShippingCost.variant.parse("flatrate").ok).toBe(false);
  });

  it.each(["flatrate", "toString"])("throws when asked to use the unknown variant %s", (name) => {
    expect(() => ShippingCost.use(name as "flatRate", { total: { amountCents: 1 } })).toThrow(
      `Strategy "ShippingCost" has no variant "${name}"`,
    );
  });

  it("throws StrategyValidationError when the input is invalid", () => {
    expect(() => ShippingCost.flatRate({ total: { amountCents: -1 } })).toThrow(
      StrategyValidationError,
    );
  });

  it("throws StrategyValidationError when a variant returns an invalid output", () => {
    const Discount = strategy("Discount", {
      input: t.object({}),
      output: t.int().min(0),
      variants: { broken: () => -1 },
    });

    expect(() => Discount.broken({})).toThrow(/^Invalid output of Discount: /);
  });

  it("rejects a strategy without variants", () => {
    expect(() =>
      strategy("Empty", { input: t.object({}), output: t.int(), variants: {} }),
    ).toThrow('Strategy "Empty" needs at least one variant.');
  });

  it.each(["name", "variant", "use"])("rejects a variant named %s", (variantName) => {
    const define = () =>
      strategy("Bad", {
        input: t.object({}),
        output: t.int(),
        variants: { [variantName]: () => 1 },
      });

    expect(define).toThrow(`Strategy "Bad" cannot define reserved variant "${variantName}"`);
  });

  it("types the variant names, the input, and the output", () => {
    const cost = ShippingCost.flatRate({ total: { amountCents: 1 } });

    expectTypeOf<Infer<typeof ShippingCost.variant>>().toEqualTypeOf<
      "flatRate" | "freeAboveFifty"
    >();
    expectTypeOf(cost.isAtLeast(1)).toEqualTypeOf<boolean>();
    // @ts-expect-error "flatrate" is not a variant.
    expectTypeOf(ShippingCost.use).toBeCallableWith("flatrate", { total: { amountCents: 1 } });
  });
});
