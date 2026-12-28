import type { OperationSchemaEntry, SchemaDocument, TypeIr } from "fuchsiajs";

const SUPPORTED_VERSION = 1;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

type JsonObject = Readonly<Record<string, unknown>>;

function invalid(path: string, expected: string): Error {
  return new Error(`Invalid schema document: "${path}" must be ${expected}.`);
}

function parseObject(value: unknown, path: string): JsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid(path, "an object");
  }
  return value as JsonObject;
}

function parseString(value: unknown, path: string): string {
  if (typeof value !== "string") {
    throw invalid(path, "a string");
  }
  return value;
}

function parseLiteral(value: unknown, path: string): string | number | boolean {
  if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
    throw invalid(path, "a string, number, or boolean");
  }
  return value;
}

function parseArray<Element>(
  value: unknown,
  path: string,
  parseElement: (element: unknown, path: string) => Element,
): Element[] {
  if (!Array.isArray(value)) {
    throw invalid(path, "an array");
  }
  return value.map((element, index) =>
    parseElement(element, `${path}.${index}`),
  );
}

function parseTypes(value: unknown, path: string): Record<string, TypeIr> {
  return Object.fromEntries(
    Object.entries(parseObject(value, path)).map(([name, type]) => [
      name,
      parseType(type, `${path}.${name}`),
    ]),
  );
}

/** Leaves out limits such as `min` or `format`, which types cannot express. */
function parseType(value: unknown, path: string): TypeIr {
  const type = parseObject(value, path);
  const kind = type.kind as TypeIr["kind"];
  switch (kind) {
    case "string":
    case "int":
    case "number":
    case "boolean":
    case "date":
    case "void":
      return { kind };
    case "id":
      return { kind, entity: parseString(type.entity, `${path}.entity`) };
    case "enum":
      return {
        kind,
        values: parseArray(type.values, `${path}.values`, parseString),
      };
    case "literal":
      return { kind, value: parseLiteral(type.value, `${path}.value`) };
    case "object":
      return { kind, fields: parseTypes(type.fields, `${path}.fields`) };
    case "array":
      return { kind, element: parseType(type.element, `${path}.element`) };
    case "record":
      return { kind, value: parseType(type.value, `${path}.value`) };
    case "union":
      return {
        kind,
        options: parseArray(type.options, `${path}.options`, parseType),
      };
    case "nullable":
    case "optional":
      return { kind, inner: parseType(type.inner, `${path}.inner`) };
    default:
      throw invalid(`${path}.kind`, "a known type");
  }
}

function parseOneOf<Option extends string>(
  value: unknown,
  path: string,
  options: readonly Option[],
): Option {
  const option = options.find((candidate) => candidate === value);
  if (option === undefined) {
    throw invalid(
      path,
      options.map((candidate) => `"${candidate}"`).join(" or "),
    );
  }
  return option;
}

/** It ends up in a comment of the generated file, so it must be nothing but a date. */
function parseSunset(value: unknown, path: string): string {
  const sunset = parseString(value, path);
  if (!ISO_DAY.test(sunset)) {
    throw invalid(path, "a date such as 2027-06-01");
  }
  return sunset;
}

function parseOperation(value: unknown, path: string): OperationSchemaEntry {
  const operation = parseObject(value, path);
  return {
    context: parseString(operation.context, `${path}.context`),
    name: parseString(operation.name, `${path}.name`),
    kind: parseOneOf(operation.kind, `${path}.kind`, ["command", "query"]),
    method: parseOneOf(operation.method, `${path}.method`, ["GET", "POST"]),
    input: parseType(operation.input, `${path}.input`),
    output: parseType(operation.output, `${path}.output`),
    ...(operation.errors === undefined
      ? {}
      : { errors: parseTypes(operation.errors, `${path}.errors`) }),
    ...(operation.sunset === undefined
      ? {}
      : { sunset: parseSunset(operation.sunset, `${path}.sunset`) }),
  };
}

/** Checks a document from a server, because it is turned into source code. */
export function parseSchemaDocument(value: unknown): SchemaDocument {
  const { version, operations } = parseObject(value, "document");
  if (version !== SUPPORTED_VERSION) {
    throw invalid("version", String(SUPPORTED_VERSION));
  }
  return {
    version: SUPPORTED_VERSION,
    operations: parseArray(operations, "operations", parseOperation),
  };
}
