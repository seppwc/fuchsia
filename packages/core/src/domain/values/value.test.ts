import { describe, expect, expectTypeOf, it } from "vitest";
import { t, type Id, type Infer } from "../../schema/t";
import { aggregate } from "../aggregates/aggregate";
import { EventValidationError, event } from "../events/event";
import type { Err } from "../results/result";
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
  });

  it("throws ValueValidationError when value.create receives invalid data", () => {
    const Money = value(
      "Money",
      t.object({
        amount: t.int(),
        currency: t.string(),
      }),
    );

    expect(() => Money.create({ amount: 12.5, currency: "USD" })).toThrow(ValueValidationError);
  });

  it("accepts valid input passing .refine() cross-field invariants", () => {
    const DateRange = value(
      "DateRange",
      t.object({
        start: t.date(),
        end: t.date(),
      }),
    ).refine((range) => range.start.getTime() <= range.end.getTime(), "start must be <= end");

    const valid = DateRange.create({
      start: new Date("2026-01-01T00:00:00.000Z"),
      end: new Date("2026-01-10T00:00:00.000Z"),
    });

    expect(valid.start).toEqual(new Date("2026-01-01T00:00:00.000Z"));
  });

  it("throws ValueValidationError when .refine() invariant fails", () => {
    const DateRange = value(
      "DateRange",
      t.object({
        start: t.date(),
        end: t.date(),
      }),
    ).refine((range) => range.start.getTime() <= range.end.getTime(), "start must be <= end");

    expect(() =>
      DateRange.create({
        start: new Date("2026-01-10T00:00:00.000Z"),
        end: new Date("2026-01-01T00:00:00.000Z"),
      }),
    ).toThrow("Invalid DateRange: start must be <= end");
  });

  it("parses unknown input with schema coercion via .parse()", () => {
    const DateRange = value(
      "DateRange",
      t.object({
        start: t.date(),
        end: t.date(),
      }),
    );

    const parsed = DateRange.parse({
      start: "2026-01-01T00:00:00.000Z",
      end: "2026-01-10T00:00:00.000Z",
    });

    expect(parsed).toEqual({
      ok: true,
      value: {
        start: new Date("2026-01-01T00:00:00.000Z"),
        end: new Date("2026-01-10T00:00:00.000Z"),
      },
    });
  });

  it("returns a new value from a method and leaves the original unchanged", () => {
    const Money = createMoney();
    const price = Money.create({ amount: 500, currency: "USD" });

    const total = price.add({ amount: 250, currency: "USD" }).add(price);

    expect(total).toEqual({ amount: 1250, currency: "USD" });
    expect(price.amount).toBe(500);
    expect(Object.isFrozen(total)).toBe(true);
    expectTypeOf(total).toEqualTypeOf(price);
  });

  it("returns whatever a method returns that is not a new value", () => {
    const price = createMoney().create({ amount: 500, currency: "USD" });

    const isFree = price.isFree();

    expect(isFree).toBe(false);
    expectTypeOf(isFree).toEqualTypeOf<boolean>();
  });

  it("checks refinements on the values that methods create", () => {
    const Money = createMoney().refine((money) => money.amount <= 600, "over the limit");
    const price = Money.create({ amount: 500, currency: "USD" });

    expect(() => price.add(price)).toThrow("Invalid Money: over the limit");
  });

  it("gives nested values their methods, from plain data", () => {
    const Money = createMoney();
    const Cart = aggregate("Cart", {
      state: t.object({ id: t.string(), total: Money, extras: t.array(Money) }),
      errors: {},
      actions: {
        addExtra({ state }, price: Infer<typeof Money>) {
          return { ...state, total: state.total.add(price), extras: [...state.extras, price] };
        },
        clear({ state }) {
          return { ...state, total: { amount: 0, currency: "USD" }, extras: [] };
        },
      },
    });
    const cart = Cart.create({
      id: "c1",
      total: { amount: 100, currency: "USD" },
      extras: [{ amount: 100, currency: "USD" }],
    });

    cart.addExtra(Money.create({ amount: 50, currency: "USD" }));

    expect(cart.state.total).toEqual({ amount: 150, currency: "USD" });
    expect(cart.state.extras.map((extra) => extra.add(extra).amount)).toEqual([200, 100]);
    cart.clear();
    expect(cart.state.total.isFree()).toBe(true);
  });

  it("stores only the data of a value", () => {
    const price = createMoney().create({ amount: 500, currency: "USD" });

    expect(JSON.stringify(price)).toBe('{"amount":500,"currency":"USD"}');
    expect(Object.keys(price)).toEqual(["amount", "currency"]);
  });

  it.each([
    { methodName: "then", message: 'cannot define reserved method "then"' },
    { methodName: "toJSON", message: 'cannot define reserved method "toJSON"' },
    { methodName: "amount", message: 'both a field and a method named "amount"' },
  ])("throws when a method is named $methodName", ({ methodName, message }) => {
    expect(() =>
      value("Money", t.object({ amount: t.int() }), { [methodName]: () => true }),
    ).toThrow(message);
  });

  it("throws when a value that is not an object has methods", () => {
    expect(() =>
      // @ts-expect-error a string cannot carry methods
      value("Email", t.string(), { domain: () => "example.com" }),
    ).toThrow("needs a t.object() schema");
  });

  it("returns the error of a rule that the input breaks", () => {
    const Subject = createSubject();

    const failure = Subject.tryCreate(" ");

    expect(failure).toEqual({ ok: false, error: "emptySubject", data: undefined });
    expectTypeOf<Extract<typeof failure, { ok: false }>>().toEqualTypeOf<
      Err<"emptySubject", void> | Err<"longSubject", void>
    >();
  });

  it("returns the value when every rule holds", () => {
    const created = createSubject().tryCreate("Help");

    expect(created).toEqual({ ok: true, value: "Help" });
  });

  it("throws from tryCreate() for input that does not match the schema", () => {
    const Subject = createSubject();

    expect(() => Subject.tryCreate(5 as never)).toThrow("Invalid Subject: Expected string");
  });

  it("throws from tryCreate() for a broken rule without an error", () => {
    const Even = value("Even", t.int()).refine((count) => count % 2 === 0, "must be even");

    expect(() => Even.tryCreate(3)).toThrow("Invalid Even: must be even");
  });

  it("checks rules with an error in create() and parse() too", () => {
    const Subject = createSubject();

    expect(() => Subject.create("")).toThrow("Invalid Subject: emptySubject");
    expect(Subject.parse("").ok).toBe(false);
  });

  it("lets an action return the failure of a value", () => {
    const Subject = createSubject();
    const Ticket = aggregate("Ticket", {
      state: t.object({ id: t.string(), subject: Subject }),
      errors: Subject.errors.pick("emptySubject", "longSubject"),
      actions: {
        rename({ state }, text: string) {
          const subject = Subject.tryCreate(text);
          if (!subject.ok) return subject;
          return { ...state, subject: subject.value };
        },
      },
    });
    const ticket = Ticket.create({ id: "t1", subject: "Help" });

    const result = ticket.rename("");

    expect(result).toEqual({ ok: false, error: "emptySubject", data: undefined });
    expect(ticket.state.subject).toBe("Help");
  });

  it.each([
    { other: { amount: 500, currency: "USD" }, isEqual: true },
    { other: { currency: "USD", amount: 500 }, isEqual: true },
    { other: { amount: 500, currency: "EUR" }, isEqual: false },
  ])("compares the data of values: $other", ({ other, isEqual }) => {
    const Money = createMoney();
    const price = Money.create({ amount: 500, currency: "USD" });

    expect(price.equals(Money.create(other))).toBe(isEqual);
    expect(price.equals(other)).toBe(isEqual);
  });

  it("compares nested values and dates", () => {
    const Booking = value("Booking", t.object({ price: createMoney(), at: t.date() }));
    const booking = Booking.create({
      price: { amount: 500, currency: "USD" },
      at: new Date("2026-01-01"),
    });

    expect(booking.equals({ ...booking, at: new Date("2026-01-01") })).toBe(true);
    expect(booking.equals({ ...booking, at: new Date("2026-01-02") })).toBe(false);
  });

  it("compares a value that has no methods of its own, and one with a rule", () => {
    const Point = value("Point", t.object({ x: t.int() })).refine(({ x }) => x >= 0, "too low");
    const point = Point.create({ x: 1 });

    expect(point.equals(Point.create({ x: 1 }))).toBe(true);
    expect(point.equals({ x: -1 })).toBe(false);
    expect(Object.keys(point)).toEqual(["x"]);
  });

  it("keeps an equals() of its own, and a field with that name", () => {
    const Name = value("Name", t.object({ text: t.string() }), {
      equals: ({ value: name }, other: { text: string }) =>
        name.text.toLowerCase() === other.text.toLowerCase(),
    });
    const Rule = value("Rule", t.object({ equals: t.string() }));

    expect(Name.create({ text: "Ada" }).equals({ text: "ada" })).toBe(true);
    expect(Rule.create({ equals: "x" }).equals).toBe("x");
  });

  it("prefers its own methods to those of the value that it wraps", () => {
    const Price = value("Price", createMoney(), { isFree: () => "never" });

    const price = Price.create({ amount: 0, currency: "USD" });

    expect(price.isFree()).toBe("never");
  });

  it.each([
    ["a field", (address: string) => ({ main: { address }, others: [] })],
    ["a list", (address: string) => ({ main: { address: "x" }, others: [{ address }] })],
  ])("uses the equals() of a value in %s", (_name, contactsOf) => {
    const Email = createEmail();
    const Contacts = value("Contacts", t.object({ main: Email, others: t.array(Email) }));
    const contacts = Contacts.create(contactsOf("Ada@x.com"));

    expect(contacts.equals(contactsOf("ada@x.com"))).toBe(true);
    expect(contacts.equals(contactsOf("bob@x.com"))).toBe(false);
  });

  it("does not use equals() for a value of another kind", () => {
    const Phone = value("Phone", t.object({ number: t.string() }));
    const Contact = value("Contact", t.object({ via: t.union([createEmail(), Phone]) }));
    const contact = Contact.create({ via: { address: "ada@x.com" } });

    expect(contact.equals({ via: { number: "1" } })).toBe(false);
  });

  it("only accepts an equals() that takes the data of the value", () => {
    const TextSchema = t.object({ text: t.string() });

    // @ts-expect-error a value that contains this one would pass it an object
    value("Name", TextSchema, { equals: ({ value: name }, other: string) => name.text === other });
  });

  it("leaves a value that is not an object as it is", () => {
    const Tags = value("Tags", t.array(t.string()));

    expect(createSubject().create("Help")).toBe("Help");
    expect(Tags.create(["a"])).toEqual(["a"]);
  });

  function createEmail() {
    return value("Email", t.object({ address: t.string() }), {
      equals: ({ value: email }, other: { address: string }) =>
        email.address.toLowerCase() === other.address.toLowerCase(),
    });
  }

  function createSubject() {
    return value("Subject", t.string())
      .refine((subject) => subject.trim() !== "", { error: "emptySubject" })
      .refine((subject) => subject.length <= 120, { error: "longSubject" });
  }

  function createMoney() {
    const MoneySchema = t.object({ amount: t.int(), currency: t.string() });
    return value("Money", MoneySchema, {
      add({ value: money, create }, other: Infer<typeof MoneySchema>) {
        return create({ ...money, amount: money.amount + other.amount });
      },
      isFree: ({ value: money }) => money.amount === 0,
    });
  }
});

describe("event()", () => {
  it("creates frozen typed domain events", () => {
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
  });

  it("throws EventValidationError when event.create receives invalid payload", () => {
    const OrderPlaced = event(
      "OrderPlaced",
      t.object({
        orderId: t.id("Order"),
        totalAmount: t.int().min(1),
      }),
    );

    expect(() =>
      OrderPlaced.create({
        orderId: "ord_123" as Id<"Order">,
        totalAmount: 0,
      }),
    ).toThrow(EventValidationError);
  });
});
