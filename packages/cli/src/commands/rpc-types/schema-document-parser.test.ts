import { describe, expect, it } from "vitest";
import { parseSchemaDocument } from "./schema-document-parser";

describe("parseSchemaDocument", () => {
  it("keeps every kind of type", () => {
    const input = {
      kind: "object",
      fields: {
        id: { kind: "id", entity: "order" },
        note: {
          kind: "optional",
          inner: { kind: "nullable", inner: { kind: "string" } },
        },
        sizes: { kind: "array", element: { kind: "enum", values: ["s", "m"] } },
        since: {
          kind: "union",
          options: [{ kind: "date" }, { kind: "int" }, { kind: "boolean" }],
        },
        nothing: { kind: "void" },
      },
    };

    const document = parseSchemaDocument(
      createDocument({ input, sunset: "2027-06-01" }),
    );

    expect(document.operations[0]).toMatchObject({
      input,
      sunset: "2027-06-01",
    });
  });

  it.each([
    [
      { sunset: "2027-06-01 */ evil() /*" },
      '"operations.0.sunset" must be a date',
    ],
    [{ name: ["ping"] }, '"operations.0.name" must be a string'],
    [{ method: "DELETE" }, '"operations.0.method" must be "GET" or "POST"'],
    [
      { output: { kind: "map" } },
      '"operations.0.output.kind" must be a known type',
    ],
    [
      { input: { kind: "enum", values: [{}] } },
      '"operations.0.input.values.0" must be a string',
    ],
    [
      { errors: { gone: null } },
      '"operations.0.errors.gone" must be an object',
    ],
  ])("rejects an operation with %j", (fields, message) => {
    expect(() => parseSchemaDocument(createDocument(fields))).toThrow(message);
  });

  it.each([
    [[], '"document" must be an object'],
    [{ version: 2, operations: [] }, '"version" must be 1'],
    [{ version: 1 }, '"operations" must be an array'],
  ])("rejects the document %j", (document, message) => {
    expect(() => parseSchemaDocument(document)).toThrow(message);
  });

  function createDocument(fields: Readonly<Record<string, unknown>>): unknown {
    const type = { kind: "object", fields: {} };
    const operation = {
      context: "health",
      name: "ping",
      kind: "query",
      method: "GET",
    };
    return {
      version: 1,
      operations: [{ ...operation, input: type, output: type, ...fields }],
    };
  }
});
