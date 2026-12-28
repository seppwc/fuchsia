import { describe, expect, expectTypeOf, it } from "vitest";
import { t, type Id, type Infer } from "./t";
import { SCHEMA_DOCUMENT_VERSION, toTypeIr, type SchemaDocument } from "./type-ir";

describe("t schema DSL", () => {
  it("validates primitives, branded ids, nested objects, arrays, optionals, and .min()", () => {
    const OrderSchema = t.object({
      id: t.id("Order"),
      customerName: t.string(),
      quantity: t.int().min(1),
      express: t.boolean(),
      placedAt: t.date(),
      status: t.enum(["draft", "placed"]),
      tags: t.array(t.string()),
      note: t.optional(t.string()),
      shipping: t.object({
        city: t.string(),
      }),
    });
    const placedAt = new Date("2026-12-24T10:00:00.000Z");

    const result = OrderSchema.parse({
      id: "ord_123",
      customerName: "Ada Lovelace",
      quantity: 1,
      express: true,
      placedAt: placedAt.toISOString(),
      status: "placed",
      tags: ["priority"],
      shipping: { city: "London" },
    });

    expect(result).toEqual({
      ok: true,
      value: {
        id: "ord_123",
        customerName: "Ada Lovelace",
        quantity: 1,
        express: true,
        placedAt,
        status: "placed",
        tags: ["priority"],
        shipping: { city: "London" },
      },
    });
  });

  it("returns structured field errors on invalid input", () => {
    const OrderSchema = t.object({
      id: t.id("Order"),
      status: t.enum(["draft", "placed"]),
      placedAt: t.date(),
      lines: t.array(
        t.object({
          quantity: t.int().min(1),
        }),
      ),
    });

    const result = OrderSchema.parse({
      id: "",
      status: "cancelled",
      placedAt: "not-a-date",
      lines: [{ quantity: 0 }, { quantity: 1.5 }],
    });

    expect(result).toEqual({
      ok: false,
      issues: [
        { path: ["id"], code: "invalid_id", message: "Expected non-empty Order ID" },
        { path: ["status"], code: "invalid_enum", message: "Expected one of: draft, placed" },
        { path: ["placedAt"], code: "invalid_date", message: "Expected valid ISO date string" },
        { path: ["lines", 0, "quantity"], code: "too_small", message: "Expected integer >= 1" },
        { path: ["lines", 1, "quantity"], code: "invalid_type", message: "Expected integer" },
      ],
    });
  });

  it("serializes schemas to versioned TypeIr", () => {
    const InputSchema = t.object({
      orderId: t.id("Order"),
      quantity: t.int().min(1),
      status: t.enum(["draft", "placed"]),
      note: t.optional(t.string()),
      tags: t.array(t.boolean()),
      createdAt: t.date(),
    });

    const doc: SchemaDocument = {
      version: SCHEMA_DOCUMENT_VERSION,
      operations: [
        {
          context: "ordering",
          name: "placeOrder",
          kind: "command",
          method: "POST",
          input: toTypeIr(InputSchema),
          output: toTypeIr(t.object({ ok: t.boolean() })),
        },
      ],
    };

    expect(doc).toEqual({
      version: 1,
      operations: [
        {
          context: "ordering",
          name: "placeOrder",
          kind: "command",
          method: "POST",
          input: {
            kind: "object",
            fields: {
              orderId: { kind: "id", entity: "Order" },
              quantity: { kind: "int", min: 1 },
              status: { kind: "enum", values: ["draft", "placed"] },
              note: { kind: "optional", inner: { kind: "string" } },
              tags: { kind: "array", element: { kind: "boolean" } },
              createdAt: { kind: "date" },
            },
          },
          output: {
            kind: "object",
            fields: {
              ok: { kind: "boolean" },
            },
          },
        },
      ],
    });
  });

  it("enforces Infer<S> types via expectTypeOf", () => {
    const UserSchema = t.object({
      id: t.id("User"),
      name: t.string(),
      age: t.int().min(0),
      active: t.boolean(),
      joinedAt: t.date(),
      role: t.enum(["admin", "member"]),
      tags: t.array(t.string()),
      bio: t.optional(t.string()),
    });

    type User = Infer<typeof UserSchema>;

    expectTypeOf<User>().toEqualTypeOf<{
      id: Id<"User">;
      name: string;
      age: number;
      active: boolean;
      joinedAt: Date;
      role: "admin" | "member";
      tags: string[];
      bio?: string | undefined;
    }>();
    expectTypeOf<Id<"User">>().not.toEqualTypeOf<Id<"Order">>();
    expectTypeOf<string>().not.toMatchTypeOf<Id<"User">>();
  });

  it("preserves the stricter minimum when chaining .min() on t.int()", () => {
    const schema = t.int().min(10).min(5);

    expect(schema.parse(7)).toEqual({
      ok: false,
      issues: [{ path: [], code: "too_small", message: "Expected integer >= 10" }],
    });
    expect(schema.parse(10)).toEqual({ ok: true, value: 10 });
    expect(schema.toIr()).toEqual({ kind: "int", min: 10 });
  });

  it("limits the length of a string, keeping the strictest limits", () => {
    const schema = t.string().min(1).min(2).max(5).max(4);

    expect(schema.parse("a")).toEqual({
      ok: false,
      issues: [{ path: [], code: "too_small", message: "Expected at least 2 character(s)" }],
    });
    expect(schema.parse("abcde")).toEqual({
      ok: false,
      issues: [{ path: [], code: "too_big", message: "Expected at most 4 character(s)" }],
    });
    expect([schema.parse("ab").ok, schema.parse("abcd").ok]).toEqual([true, true]);
    expect(schema.toIr()).toEqual({ kind: "string", min: 2, max: 4 });
  });

  it("accepts null for a nullable field, but still requires the field", () => {
    const schema = t.object({ note: t.nullable(t.string()) });

    expectTypeOf<Infer<typeof schema>>().toEqualTypeOf<{ note: string | null }>();
    expect(schema.parse({ note: null })).toEqual({ ok: true, value: { note: null } });
    expect(schema.parse({ note: "hi" })).toEqual({ ok: true, value: { note: "hi" } });
    expect(schema.parse({}).ok).toBe(false);
    expect(schema.toIr()).toEqual({
      kind: "object",
      fields: { note: { kind: "nullable", inner: { kind: "string" } } },
    });
  });

  it("parses a union with the first option that accepts the input", () => {
    const schema = t.union([
      t.object({ kind: t.enum(["card"]), last4: t.string() }),
      t.object({ kind: t.enum(["cash"]) }),
    ]);

    expectTypeOf<Infer<typeof schema>>().toEqualTypeOf<
      { kind: "card"; last4: string } | { kind: "cash" }
    >();
    expect(schema.parse({ kind: "cash", last4: "dropped" })).toEqual({
      ok: true,
      value: { kind: "cash" },
    });
    expect(schema.parse({ kind: "card" })).toEqual({
      ok: false,
      issues: [
        {
          path: [],
          code: "invalid_union",
          message: "Expected a value that matches one of the options",
        },
      ],
    });
    expect(schema.toIr()).toMatchObject({
      kind: "union",
      options: [{ kind: "object" }, { kind: "object" }],
    });
  });

  it("accepts only undefined for t.void()", () => {
    const schema = t.void();

    expectTypeOf<Infer<typeof schema>>().toEqualTypeOf<void>();
    expect(schema.parse(undefined)).toEqual({ ok: true, value: undefined });
    expect(schema.parse({})).toEqual({
      ok: false,
      issues: [{ path: [], code: "invalid_type", message: "Expected no value" }],
    });
    expect(schema.toIr()).toEqual({ kind: "void" });
  });

  it.each([
    { schema: t.int().min(2).min(1).max(4).max(5), kind: "int", label: "integer", valid: 3 },
    { schema: t.number().min(2).min(1).max(4).max(5), kind: "number", label: "number", valid: 2.5 },
  ])("limits a $label, keeping the strictest limits", ({ schema, kind, label, valid }) => {
    expect(schema.parse(valid)).toEqual({ ok: true, value: valid });
    expect(schema.parse(1)).toEqual(issue("too_small", `Expected ${label} >= 2`));
    expect(schema.parse(5)).toEqual(issue("too_big", `Expected ${label} <= 4`));
    expect(schema.toIr()).toEqual({ kind, min: 2, max: 4 });
  });

  it.each([NaN, Infinity, "1.5"])("does not accept %s as a number", (input) => {
    expect(t.number().parse(input)).toEqual(issue("invalid_type", "Expected number"));
  });

  it.each([
    { format: "email", input: "ada.l+x@mail.example.com", accepted: true },
    { format: "email", input: "ada@", accepted: false },
    { format: "email", input: "ada@example.com\nbcc:eve@example.com", accepted: false },
    { format: "uuid", input: "0190F5A8-7C3B-7D2E-9A41-3B6F2C1D0E9F", accepted: true },
    { format: "uuid", input: "0190f5a87c3b7d2e9a413b6f2c1d0e9f", accepted: false },
  ] as const)("checks the format $format of $input", ({ format, input, accepted }) => {
    const schema = t.string().format(format);

    expect(schema.parse(input).ok).toBe(accepted);
    expect(schema.toIr()).toEqual({ kind: "string", format });
  });

  it("reports a string that does not match its pattern, with the message of the schema", () => {
    const schema = t.string().pattern(/^[A-Z]{3}$/u, "Expected a currency code").max(3);

    expect(schema.parse("EUR")).toEqual({ ok: true, value: "EUR" });
    expect(schema.parse("eur")).toEqual(issue("invalid_format", "Expected a currency code"));
    expect(schema.toIr()).toEqual({ kind: "string", max: 3, pattern: "^[A-Z]{3}$" });
  });

  it.each([
    { label: "a flag that /schema cannot show", create: () => t.string().pattern(/a/i) },
    { label: "a second pattern", create: () => t.string().pattern(/a/).pattern(/b/) },
    { label: "a second format", create: () => t.string().format("email").format("uuid") },
    { label: "a literal without a JSON value", create: () => t.literal(NaN) },
  ])("rejects $label", ({ create }) => {
    expect(create).toThrow();
  });

  it("accepts only the value of a literal", () => {
    const schema = t.literal(2);

    expectTypeOf<Infer<typeof schema>>().toEqualTypeOf<2>();
    expect(schema.parse(2)).toEqual({ ok: true, value: 2 });
    expect(schema.parse("2")).toEqual(issue("invalid_literal", "Expected 2"));
    expect(schema.toIr()).toEqual({ kind: "literal", value: 2 });
  });

  it("parses the values of a record under any key", () => {
    const schema = t.record(t.int());

    expectTypeOf<Infer<typeof schema>>().toEqualTypeOf<Record<string, number>>();
    expect(schema.parse({ "sku-1": 2, b: 3 })).toEqual({ ok: true, value: { "sku-1": 2, b: 3 } });
    expect(schema.parse({ a: 1, b: "x" })).toEqual(issue("invalid_type", "Expected integer", ["b"]));
    expect(schema.parse([1])).toEqual(issue("invalid_type", "Expected object"));
    expect(schema.toIr()).toEqual({ kind: "record", value: { kind: "int" } });
  });

  it("does not let a record replace the prototype", () => {
    const schema = t.record(t.object({ isAdmin: t.boolean() }));
    const input: unknown = JSON.parse('{ "__proto__": { "isAdmin": true } }');

    const result = schema.parse(input);

    expect(result.ok && Object.getPrototypeOf(result.value)).toBe(Object.prototype);
  });

  it("reports the issues of the option that the discriminator selects", () => {
    const schema = t.discriminatedUnion("method", [
      t.object({ method: t.literal("card"), last4: t.string().min(4) }),
      t.object({ method: t.enum(["cash", "check"]) }),
    ]);

    expectTypeOf<Infer<typeof schema>>().toEqualTypeOf<
      { method: "card"; last4: string } | { method: "cash" | "check" }
    >();
    expect(schema.parse({ method: "check" })).toEqual({ ok: true, value: { method: "check" } });
    expect(schema.parse({ method: "card", last4: "1" })).toEqual(
      issue("too_small", "Expected at least 4 character(s)", ["last4"]),
    );
    expect(schema.parse({ method: "gold" })).toEqual(
      issue("invalid_enum", "Expected one of: card, cash, check", ["method"]),
    );
    expect(schema.toIr()).toMatchObject({ kind: "union", discriminator: "method" });
  });

  it.each([
    {
      label: "an option without the field",
      options: [t.object({ a: t.literal(1) }), t.object({})],
      message: /must be an object with a t.literal\(\) or t.enum\(\) field "a"/,
    },
    {
      label: "two options for one value",
      options: [t.object({ a: t.literal("x") }), t.object({ a: t.enum(["x", "y"]) })],
      message: /more than one option for "x"/,
    },
  ])("rejects a discriminated union with $label", ({ options, message }) => {
    expect(() => t.discriminatedUnion("a", options as never)).toThrow(message);
  });

  function issue(code: string, message: string, path: readonly (string | number)[] = []) {
    return { ok: false, issues: [{ path, code, message }] };
  }
});
