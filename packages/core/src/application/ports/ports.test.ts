import { describe, expect, expectTypeOf, it } from "vitest";
import {
  adapter,
  isPort,
  writePort,
  readPort,
  type InferPortMethods,
  type Port,
  type ReadPort,
  type WritePort,
} from "./ports";
import { bindPort } from "./adapter-registry";

interface PaymentMethods {
  charge(orderId: string, cents: number): Promise<{ ok: boolean }>;
  refund(orderId: string): Promise<{ ok: boolean }>;
}

interface OrderViewMethods {
  forCustomer(customerId: string): Promise<{ orderId: string; status: string }[]>;
  byId(orderId: string): Promise<{ orderId: string; status: string } | null>;
}

describe("ports and adapters", () => {
  it("distinguishes readPort from write port at compile time via expectTypeOf", () => {
    const Payments = writePort<PaymentMethods>("payments");
    const OrderViews = readPort<OrderViewMethods>("orderViews");

    expect(Payments.name).toBe("payments");
    expect(Payments.kind).toBe("write");
    expect(OrderViews.name).toBe("orderViews");
    expect(OrderViews.kind).toBe("read");
    expect(isPort(Payments)).toBe(true);
    expect(isPort(OrderViews)).toBe(true);
    expect(isPort({})).toBe(false);

    expectTypeOf(Payments).toEqualTypeOf<WritePort<PaymentMethods>>();
    expectTypeOf(OrderViews).toEqualTypeOf<ReadPort<OrderViewMethods>>();
    expectTypeOf<WritePort<PaymentMethods>>().not.toMatchTypeOf<Port<PaymentMethods, "read">>();
    expectTypeOf<ReadPort<OrderViewMethods>>().not.toMatchTypeOf<Port<OrderViewMethods, "write">>();
    expectTypeOf<InferPortMethods<typeof Payments>>().toEqualTypeOf<PaymentMethods>();
    expectTypeOf<InferPortMethods<typeof OrderViews>>().toEqualTypeOf<OrderViewMethods>();
  });

  it("preserves token and records allowedMethods when narrowing with .pick()", () => {
    const Payments = writePort<PaymentMethods>("payments");

    const ChargeOnly = Payments.pick("charge");

    expectTypeOf(ChargeOnly).toEqualTypeOf<WritePort<Pick<PaymentMethods, "charge">>>();
    expect(ChargeOnly.token).toBe(Payments.token);
    expect(ChargeOnly.allowedMethods).toEqual(["charge"]);
  });

  it("hides unpicked methods on the runtime proxy returned by bindPort()", async () => {
    const Payments = writePort<PaymentMethods>("payments");
    const ChargeOnly = Payments.pick("charge");
    const impl: PaymentMethods = {
      charge: async (orderId, cents) => ({ ok: orderId === "ord_1" && cents === 500 }),
      refund: async () => ({ ok: true }),
    };

    const narrowed = bindPort(ChargeOnly, impl);

    expect(Object.keys(narrowed)).toEqual(["charge"]);
    expect("charge" in narrowed).toBe(true);
    expect("refund" in narrowed).toBe(false);
    expect((narrowed as unknown as Record<string, unknown>).refund).toBeUndefined();
    await expect(narrowed.charge("ord_1", 500)).resolves.toEqual({ ok: true });
  });

  it("preserves readPort kind and narrows methods across chained .pick()", async () => {
    const OrderViews = readPort<OrderViewMethods>("orderViews");
    const ByIdOnly = OrderViews.pick("forCustomer", "byId").pick("byId");
    const fullImpl: OrderViewMethods = {
      forCustomer: async () => [],
      byId: async (orderId) => ({ orderId, status: "placed" }),
    };

    const bound = bindPort(ByIdOnly, fullImpl);

    expectTypeOf(ByIdOnly).toEqualTypeOf<ReadPort<Pick<OrderViewMethods, "byId">>>();
    expect(ByIdOnly.kind).toBe("read");
    expect(Object.keys(bound)).toEqual(["byId"]);
    expect("forCustomer" in bound).toBe(false);
    await expect(bound.byId("ord_2")).resolves.toEqual({ orderId: "ord_2", status: "placed" });
  });

  it("throws when .pick() is called with no arguments", () => {
    const Payments = writePort<PaymentMethods>("payments");

    expect(() => Payments.pick()).toThrow(/at least one method/i);
  });

  it("rejects picking a method not present in an already-picked port", () => {
    const Payments = writePort<PaymentMethods>("payments");
    const ChargeOnly = Payments.pick("charge");

    // @ts-expect-error refund was not picked on ChargeOnly
    expect(() => ChargeOnly.pick("refund")).toThrow();
  });

  it("creates a frozen PortAdapter via adapter() and binds to picked ports", async () => {
    const Payments = writePort<PaymentMethods>("payments");
    const payments: PaymentMethods = {
      charge: async () => ({ ok: true }),
      refund: async () => ({ ok: false }),
    };
    const paymentAdapter = adapter(Payments, payments);

    const bound = bindPort(Payments.pick("refund"), payments);

    expect(Object.isFrozen(paymentAdapter)).toBe(true);
    expect(paymentAdapter.kind).toBe("adapter");
    expect(paymentAdapter.port).toBe(Payments);
    await expect(bound.refund("ord_1")).resolves.toEqual({ ok: false });
  });

  it.each([
    { label: "empty write port name", create: () => writePort("") },
    { label: "whitespace readPort name", create: () => readPort("   ") },
  ])("throws on invalid port name: $label", ({ create }) => {
    expect(create).toThrow(/non-empty string/i);
  });

  it("throws in bindPort() when a required picked method is missing", () => {
    const Payments = writePort<PaymentMethods>("payments");
    const ChargeOnly = Payments.pick("charge");

    expect(() => bindPort(ChargeOnly, {} as unknown as PaymentMethods)).toThrow(/missing method/i);
  });

  it.each([null, "not-an-object", 42])(
    "throws when adapter() receives non-object implementation %s",
    (invalidImpl) => {
      const Payments = writePort<PaymentMethods>("payments");

      expect(() => adapter(Payments, invalidImpl as unknown as PaymentMethods)).toThrow(
        /requires an object/i,
      );
    },
  );

  it.each([null, "not-an-object", 42])(
    "throws when bindPort() receives non-object implementation %s",
    (invalidImpl) => {
      const Payments = writePort<PaymentMethods>("payments");

      expect(() => bindPort(Payments, invalidImpl as unknown as PaymentMethods)).toThrow(
        /non-object/i,
      );
    },
  );
});
