import { command, query, t } from "fuchsiajs";
import { buildOpenApiDocument } from "fuchsiajs/runtime";
import { describe, expect, it } from "vitest";
import { parseOpenApiDocument } from "./openapi-document-parser";

const APP_INFO = { name: "ordering", version: "1.0.0" };
const RESPONSE_SCHEMA = "responses.200.content.application/json.schema";

describe("parseOpenApiDocument", () => {
  it("reads back every kind of type", () => {
    const input = t.object({
      note: t.optional(t.nullable(t.string())),
      sizes: t.array(t.enum(["s", "m"])),
      since: t.union([t.date(), t.int(), t.boolean()]),
      ratios: t.record(t.number()),
      version: t.literal(2),
      nothing: t.void(),
    });
    const place = command({
      access: "public",
      schema: {
        input,
        output: t.void(),
        errors: { full: t.void(), late: t.object({ days: t.int() }) },
      },
      uses: {},
      run: ({ ok }) => ok(undefined),
      examples: [{ name: "invalid", input: {} as never, expect: { error: "invalidInput" } }],
    });

    const operations = parseOpenApiDocument(
      buildOpenApiDocument({ "ordering.place": place }, APP_INFO),
    );

    expect(operations).toEqual([
      {
        context: "ordering",
        name: "place",
        method: "POST",
        input: input.toIr(),
        output: { kind: "void" },
        errors: {
          full: { kind: "void" },
          late: { kind: "object", fields: { days: { kind: "int" } } },
        },
      },
    ]);
  });

  it("reads the parameters of a query, and its sunset", () => {
    const input = t.object({ ids: t.array(t.string()), since: t.optional(t.date()) });
    const search = query({
      access: "public",
      schema: {
        input,
        output: t.object({}),
        errors: {},
      },
      uses: {},
      sunset: "2027-06-01",
      run: ({ ok }) => ok({}),
      examples: [{ name: "finds nothing", input: { ids: [] }, expect: { output: {} } }],
    });

    const [operation] = parseOpenApiDocument(
      buildOpenApiDocument({ "ordering.search": search }, APP_INFO),
    );

    expect(operation).toMatchObject({
      method: "GET",
      input: input.toIr(),
      sunset: "2027-06-01",
    });
  });

  it.each([
    [{ "x-sunset": "2027-06-01 */ evil() /*" }, 'x-sunset" must be a date'],
    [{ parameters: undefined }, 'parameters" must be an array'],
    [
      { parameters: [{ name: ["id"], schema: { type: "string" } }] },
      'parameters.0.name" must be a string',
    ],
    [
      { parameters: [{ name: "id", schema: { type: "map" } }] },
      'parameters.0.schema.type" must be a known type',
    ],
    [
      { parameters: [{ name: "id", schema: { type: "string", enum: [{}] } }] },
      'parameters.0.schema.enum.0" must be a string',
    ],
    [
      { parameters: [{ name: "id", schema: { const: {} } }] },
      'parameters.0.schema.const" must be a string, number, or boolean',
    ],
    [{ responses: {} }, 'responses.200" must be an object'],
    [
      { responses: respondWith({ type: "object" }) },
      `${RESPONSE_SCHEMA}.properties" must be an object`,
    ],
  ])("rejects an operation with %j", (fields, message) => {
    const get = {
      parameters: [],
      responses: respondWith({ type: "object", properties: {} }),
      ...fields,
    };
    const document = { openapi: "3.1.0", paths: { "/rpc/health.ping": { get } } };

    expect(() => parseOpenApiDocument(document)).toThrow(message);
  });

  it.each([
    [[], '"document" must be an object'],
    [{ openapi: "3.0.3", paths: {} }, '"openapi" must be 3.1.0'],
    [{ openapi: "3.1.0" }, '"paths" must be an object'],
    [{ openapi: "3.1.0", paths: { "/pets": {} } }, '"paths./pets" must be under /rpc/'],
  ])("rejects the document %j", (document, message) => {
    expect(() => parseOpenApiDocument(document)).toThrow(message);
  });

  function respondWith(schema: unknown): unknown {
    return { 200: { content: { "application/json": { schema } } } };
  }
});
