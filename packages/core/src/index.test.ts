import { describe, expect, expectTypeOf, it } from "vitest";
import {
  AggregateValidationError,
  EventValidationError,
  VERSION,
  ValueValidationError,
  aggregate,
  event,
  t,
  value,
  type Id,
  type Infer,
  type Result,
  type Schema,
  type SchemaDocument,
  type TypeIr,
  type ValidationIssue,
  type ValidationResult,
} from "./index";

describe("@fuchsiajs/core", () => {
  it("exports package version", () => {
    expect(VERSION).toBe("0.0.1");
  });

  it("exports Phase 1 schema, domain primitives, types, and validation errors", () => {
    const Email = value("Email", t.object({ address: t.string() }));
    const Created = event("Created", t.object({ address: t.string() }));
    const Item = aggregate("Item", {
      state: t.object({ email: Email }),
      errors: {},
      actions: {},
    });

    const email = Email.create({ address: "ada@example.com" });
    const created = Created.create({ address: "ada@example.com" });
    const item = Item.create({ email });

    expect(email.address).toBe("ada@example.com");
    expect(created.type).toBe("Created");
    expect(item.version).toBe(0);
    expect(ValueValidationError).toBeTypeOf("function");
    expect(EventValidationError).toBeTypeOf("function");
    expect(AggregateValidationError).toBeTypeOf("function");
    expectTypeOf<Id<"Item">>().not.toBeNever();
    expectTypeOf<Infer<typeof Email>>().not.toBeNever();
    expectTypeOf<Schema<string>>().not.toBeNever();
    expectTypeOf<ValidationIssue>().not.toBeNever();
    expectTypeOf<ValidationResult<string>>().not.toBeNever();
    expectTypeOf<TypeIr>().not.toBeNever();
    expectTypeOf<SchemaDocument>().not.toBeNever();
    expectTypeOf<Result<number, "Fail", undefined>>().not.toBeNever();
  });
});
