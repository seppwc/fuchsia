import { describe, expect, expectTypeOf, it } from "vitest";
import { t, type Id } from "../schema/t";
import { EventValidationError, event } from "./event";
import { ValueValidationError, value } from "./value";

describe("value()", () => {
  it("creates immutable value objects validated against schema", () => {
    const Money = value(
      "Money",
      t.object({
        amount: t.int(),
        currency: t.string(),
      }),
    );

    const price = Money.create({ amount: 1500, currency: "USD" });

    expect(price).toEqual({ amount: 1500, currency: "USD" });
    expect(Object.isFrozen(price)).toBe(true);
    expect(() => Money.create({ amount: 12.5, currency: "USD" })).toThrow(ValueValidationError);
  });

  it("enforces .refine() cross-field invariants", () => {
    const DateRange = value(
      "DateRange",
      t.object({
        start: t.date(),
        end: t.date(),
      }),
    ).refine((range) => range.start.getTime() <= range.end.getTime(), "start must be <= end");

    const valid = DateRange.create({
      start: "2026-01-01T00:00:00.000Z",
      end: "2026-01-10T00:00:00.000Z",
    });

    expect(valid.start).toEqual(new Date("2026-01-01T00:00:00.000Z"));
    expect(() =>
      DateRange.create({
        start: "2026-01-10T00:00:00.000Z",
        end: "2026-01-01T00:00:00.000Z",
      }),
    ).toThrow("Invalid DateRange: start must be <= end");
  });

  it("attaches pure methods without classes", () => {
    const MoneySchema = t.object({
      amount: t.int(),
      currency: t.string(),
    });
    const Money = value("Money", MoneySchema, {
      add(
        left: { readonly amount: number; readonly currency: string },
        right: { readonly amount: number; readonly currency: string },
      ) {
        return Money.create({
          amount: left.amount + right.amount,
          currency: left.currency,
        });
      },
    });

    const a = Money.create({ amount: 500, currency: "USD" });
    const b = Money.create({ amount: 250, currency: "USD" });
    const sum = Money.add(a, b);

    expect(sum).toEqual({ amount: 750, currency: "USD" });
    expect(Object.isFrozen(sum)).toBe(true);
    expect(JSON.parse(JSON.stringify(a))).toEqual({ amount: 500, currency: "USD" });
  });

  it("creates typed domain events", () => {
    const OrderPlaced = event(
      "OrderPlaced",
      t.object({
        orderId: t.id("Order"),
        totalAmount: t.int().min(1),
      }),
    );

    const created = OrderPlaced.create({
      orderId: "ord_123" as Id<"Order">,
      totalAmount: 2500,
    });

    expect(created).toEqual({
      type: "OrderPlaced",
      payload: {
        orderId: "ord_123",
        totalAmount: 2500,
      },
    });
    expect(Object.isFrozen(created)).toBe(true);
    expect(Object.isFrozen(created.payload)).toBe(true);
    expectTypeOf(created.type).toEqualTypeOf<"OrderPlaced">();
    expect(() =>
      OrderPlaced.create({
        orderId: "ord_123" as Id<"Order">,
        totalAmount: 0,
      }),
    ).toThrow(EventValidationError);
  });
});
