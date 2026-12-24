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
});
