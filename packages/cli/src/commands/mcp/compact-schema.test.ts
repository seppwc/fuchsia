import { command, query, t, type OperationDefinition } from "fuchsiajs";
import { buildOpenApiDocument } from "fuchsiajs/runtime";
import { describe, expect, it } from "vitest";
import { createCompactSchema } from "./compact-schema";

describe("createCompactSchema", () => {
  it("describes a command with the limits of its input and its errors", () => {
    const issueInvoice = command({
      access: "public",
      schema: {
        input: t.object({
          subject: t.string().min(1).max(80),
          email: t.optional(t.string().format("email")),
          code: t.string().pattern(/^[A-Z ]+$/),
          quantity: t.int().min(1),
        }),
        output: t.void(),
        errors: { blocked: t.void(), overLimit: t.object({ limit: t.int() }) },
      },
      uses: {},
      run: ({ ok }) => ok(undefined),
      examples: [{ name: "invalid", input: {} as never, expect: { error: "invalidInput" } }],
    });

    expect(compact({ "billing.issueInvoice": issueInvoice })).toEqual({
      "billing.issueInvoice": {
        kind: "command",
        method: "POST",
        input: {
          subject: "string min=1 max=80",
          "email?": "string format=email",
          code: "string pattern=^[A-Z ]+$",
          quantity: "int min=1",
        },
        output: "void",
        errors: { blocked: "void", overLimit: { limit: "int" } },
      },
    });
  });

  it("describes a query with every structure, and its sunset", () => {
    const search = query({
      access: "public",
      schema: {
        input: t.object({ ids: t.array(t.string()), since: t.optional(t.date()) }),
        output: t.object({
          kind: t.enum(["open", "closed"]),
          ratios: t.record(t.number()),
          cursor: t.nullable(t.string()),
          version: t.literal(2),
        }),
        errors: {},
      },
      uses: {},
      sunset: "2027-06-01",
      run: ({ ok }) => ok({ kind: "open", ratios: {}, cursor: null, version: 2 }),
      examples: [
        {
          name: "finds nothing",
          input: { ids: [] },
          expect: { output: { kind: "open", ratios: {}, cursor: null, version: 2 } },
        },
      ],
    });

    expect(compact({ "ordering.search": search })).toEqual({
      "ordering.search": {
        kind: "query",
        method: "GET",
        sunset: "2027-06-01",
        input: { ids: ["string"], "since?": "date" },
        output: {
          kind: { $enum: ["open", "closed"] },
          ratios: { $record: "number" },
          cursor: { $anyOf: ["string", "null"] },
          version: { $literal: 2 },
        },
      },
    });
  });

  function compact(operations: Readonly<Record<string, OperationDefinition>>) {
    return createCompactSchema(
      buildOpenApiDocument(operations, { name: "app", version: "1.0.0" }),
    );
  }
});
