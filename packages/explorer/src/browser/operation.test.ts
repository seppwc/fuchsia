import { command, query, t } from "fuchsiajs";
import { buildOpenApiDocument } from "fuchsiajs/runtime";
import { describe, expect, it } from "vitest";
import { readOperations } from "./operation";

const APP_INFO = { name: "billing", version: "1.0.0" };

describe("readOperations", () => {
  it("reads a command with the errors it declares", () => {
    const issueInvoice = command({
      access: "public",
      schema: {
        input: t.object({ customerId: t.string() }),
        output: t.void(),
        errors: { blocked: t.void(), overLimit: t.object({ limit: t.int() }) },
      },
      uses: {},
      sunset: "2027-06-01",
      run: ({ ok }) => ok(undefined),
      examples: [{ name: "invalid", input: {} as never, expect: { error: "invalidInput" } }],
    });

    const operations = readOperations(
      buildOpenApiDocument({ "billing.issueInvoice": issueInvoice }, APP_INFO),
    );

    expect(operations).toEqual([
      {
        name: "billing.issueInvoice",
        context: "billing",
        kind: "command",
        method: "POST",
        url: "rpc/billing.issueInvoice",
        sunset: "2027-06-01",
        input: {
          type: "object",
          properties: { customerId: { type: "string" } },
          required: ["customerId"],
        },
        output: { not: {} },
        errors: [
          { name: "blocked", data: { not: {} } },
          {
            name: "overLimit",
            data: { type: "object", properties: { limit: { type: "integer" } }, required: ["limit"] },
          },
        ],
      },
    ]);
  });

  it("reads the parameters of a query as its input", () => {
    const search = query({
      access: "public",
      schema: {
        input: t.object({ text: t.string(), page: t.optional(t.int()) }),
        output: t.object({ total: t.int() }),
        errors: {},
      },
      uses: {},
      run: ({ ok }) => ok({ total: 0 }),
      examples: [{ name: "finds nothing", input: { text: "" }, expect: { output: { total: 0 } } }],
    });

    const [operation] = readOperations(
      buildOpenApiDocument({ "billing.search": search }, APP_INFO),
    );

    expect(operation).toMatchObject({
      method: "GET",
      input: {
        type: "object",
        properties: { text: { type: "string" }, page: { type: "integer" } },
        required: ["text"],
      },
      output: { properties: { total: { type: "integer" } } },
    });
  });
});
