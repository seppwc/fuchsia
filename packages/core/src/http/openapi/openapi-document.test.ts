import { describe, expect, it } from "vitest";
import { command, query } from "../../application/operations/operation";
import { t } from "../../schema/t";
import { buildOpenApiDocument } from "./openapi-document";
import { toJsonSchema } from "./json-schema";

const INVALID_EXAMPLE = [
  { name: "invalid", input: {} as never, expect: { error: "invalidInput" } },
] as const;

const APP_INFO = { name: "billing", version: "2.3.0" };

describe("buildOpenApiDocument", () => {
  it("describes a command with its body, its data, and the errors it declares", () => {
    const issueInvoice = command({
      access: "public",
      schema: {
        input: t.object({ customerId: t.string().min(1) }),
        output: t.object({ invoiceId: t.string() }),
        errors: { blocked: t.void(), overLimit: t.object({ limit: t.int() }) },
      },
      uses: {},
      run: ({ ok }) => ok({ invoiceId: "inv_1" }),
      examples: INVALID_EXAMPLE,
    });

    const { openapi, info, paths } = buildOpenApiDocument(
      { "billing.issueInvoice": issueInvoice },
      APP_INFO,
    );

    expect(openapi).toBe("3.1.0");
    expect(info).toEqual({ title: "billing", version: "2.3.0" });
    expect(paths).toEqual({
      "/rpc/billing.issueInvoice": {
        post: {
          operationId: "billing.issueInvoice",
          tags: ["billing"],
          "x-fuchsia-kind": "command",
          requestBody: {
            required: true,
            ...json({
              type: "object",
              properties: { customerId: { type: "string", minLength: 1 } },
              required: ["customerId"],
            }),
          },
          responses: {
            200: {
              description: "Success",
              ...json({
                type: "object",
                properties: {
                  ok: { const: true },
                  data: {
                    type: "object",
                    properties: { invoiceId: { type: "string" } },
                    required: ["invoiceId"],
                  },
                },
                required: ["ok", "data"],
              }),
            },
            400: { $ref: "#/components/responses/invalidInput" },
            401: { $ref: "#/components/responses/unauthenticated" },
            403: { $ref: "#/components/responses/forbidden" },
            404: { $ref: "#/components/responses/notFound" },
            409: { $ref: "#/components/responses/conflict" },
            422: {
              description: "An error that the operation declares",
              ...json({
                oneOf: [
                  {
                    type: "object",
                    properties: { ok: { const: false }, error: { const: "blocked" } },
                    required: ["ok", "error"],
                  },
                  {
                    type: "object",
                    properties: {
                      ok: { const: false },
                      error: { const: "overLimit" },
                      data: {
                        type: "object",
                        properties: { limit: { type: "integer" } },
                        required: ["limit"],
                      },
                    },
                    required: ["ok", "error", "data"],
                  },
                ],
              }),
            },
            429: { $ref: "#/components/responses/rateLimited" },
            500: { $ref: "#/components/responses/internal" },
          },
        },
      },
    });
  });

  it("describes the input of a GET query as parameters", () => {
    const search = query({
      access: "public",
      schema: {
        input: t.object({ ids: t.array(t.id("order")), since: t.optional(t.date()) }),
        output: t.void(),
        errors: {},
      },
      uses: {},
      run: ({ ok }) => ok(undefined),
      examples: [{ name: "finds nothing", input: { ids: [] }, expect: { output: undefined } }],
    });

    const { paths } = buildOpenApiDocument({ "ordering.search": search }, APP_INFO);

    expect(paths["/rpc/ordering.search"]).toMatchObject({
      get: {
        "x-fuchsia-kind": "query",
        parameters: [
          {
            name: "ids",
            in: "query",
            required: true,
            schema: { type: "array", items: { type: "string", minLength: 1 } },
          },
          {
            name: "since",
            in: "query",
            required: false,
            schema: { type: "string", format: "date-time" },
          },
        ],
        responses: {
          200: json({ type: "object", properties: { ok: { const: true } }, required: ["ok"] }),
        },
      },
    });
  });

  it("marks an operation with a sunset as deprecated", () => {
    const ping = query({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({}),
        errors: {},
      },
      uses: {},
      sunset: "2027-06-01",
      run: ({ ok }) => ok({}),
      examples: [{ name: "answers", input: {}, expect: { output: {} } }],
    });

    const { paths } = buildOpenApiDocument({ "health.ping": ping }, APP_INFO);

    expect(paths["/rpc/health.ping"]).toMatchObject({
      get: { deprecated: true, "x-sunset": "2027-06-01" },
    });
  });

  it("describes each shared failure once", () => {
    const { components } = buildOpenApiDocument({}, APP_INFO);

    expect(Object.keys(components.responses).sort()).toEqual([
      "conflict",
      "forbidden",
      "internal",
      "invalidInput",
      "notFound",
      "rateLimited",
      "unauthenticated",
    ]);
    expect(components.responses.invalidInput).toMatchObject(
      json({
        properties: { error: { const: "invalidInput" }, data: { required: ["issues"] } },
        required: ["ok", "error", "data"],
      }),
    );
  });

  function json(schema: unknown) {
    return { content: { "application/json": { schema } } };
  }
});

describe("toJsonSchema", () => {
  it.each([
    [t.string().max(9).format("email"), { type: "string", maxLength: 9, format: "email" }],
    [t.string().pattern(/^\d+$/), { type: "string", pattern: "^\\d+$" }],
    [t.int().min(1).max(5), { type: "integer", minimum: 1, maximum: 5 }],
    [t.number(), { type: "number" }],
    [t.boolean(), { type: "boolean" }],
    [t.enum(["s", "m"]), { type: "string", enum: ["s", "m"] }],
    [t.record(t.int()), { type: "object", additionalProperties: { type: "integer" } }],
    [t.nullable(t.int()), { anyOf: [{ type: "integer" }, { type: "null" }] }],
    [t.union([t.int(), t.boolean()]), { anyOf: [{ type: "integer" }, { type: "boolean" }] }],
    [
      t.discriminatedUnion("by", [
        t.object({ by: t.literal("card") }),
        t.object({ by: t.literal("cash") }),
      ]),
      {
        oneOf: [
          { type: "object", properties: { by: { const: "card" } }, required: ["by"] },
          { type: "object", properties: { by: { const: "cash" } }, required: ["by"] },
        ],
      },
    ],
  ])("describes the JSON of a type (%#)", (schema, expected) => {
    expect(toJsonSchema(schema.toIr())).toEqual(expected);
  });

  it("requires only the fields that are always in the JSON", () => {
    const type = t.object({
      id: t.string(),
      note: t.optional(t.string()),
      nothing: t.void(),
      reply: t.nullable(t.optional(t.string())),
      result: t.union([t.string(), t.void()]),
    });

    expect(toJsonSchema(type.toIr()).required).toEqual(["id"]);
  });
});
