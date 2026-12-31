import type { JsonSchema } from "fuchsiajs/runtime";
import { describe, expect, it } from "vitest";
import { describeSchema } from "./schema-text";

describe("describeSchema", () => {
  it("writes the fields of an object with their limits", () => {
    const schema: JsonSchema = {
      type: "object",
      properties: {
        subject: { type: "string", minLength: 1, maxLength: 80 },
        email: { type: "string", format: "email" },
        lines: {
          type: "array",
          items: {
            type: "object",
            properties: { quantity: { type: "integer", minimum: 1 } },
            required: ["quantity"],
          },
        },
      },
      required: ["subject", "lines"],
    };

    expect(describeSchema(schema)).toBe(`{
  subject: string  // at least 1 character, at most 80 characters
  email?: string  // email
  lines: Array<{
    quantity: integer  // at least 1
  }>
}`);
  });

  it.each<[JsonSchema, string]>([
    [{ not: {} }, "nothing"],
    [{ type: "object" }, "{}"],
    [{ type: "string", format: "date-time" }, "date"],
    [{ type: "string", enum: ["open", "closed"] }, '"open" | "closed"'],
    [{ const: 2 }, "2"],
    [{ anyOf: [{ type: "boolean" }, { type: "null" }] }, "boolean | null"],
    [{ oneOf: [{ const: "a" }, { const: "b" }] }, '"a" | "b"'],
    [{ type: "object", additionalProperties: { type: "number" } }, "Record<string, number>"],
  ])("writes %j as a type", (schema, expected) => {
    expect(describeSchema(schema)).toBe(expected);
  });
});
