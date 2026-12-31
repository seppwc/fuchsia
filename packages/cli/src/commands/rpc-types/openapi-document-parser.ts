import type { TypeIr } from "fuchsiajs";
import type { OperationMethod } from "fuchsiajs/internal";
import type { RpcOperation } from "./rpc-operation";

const SUPPORTED_VERSION = "3.1.0";
const RPC_PREFIX = "/rpc/";
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const VOID: TypeIr = { kind: "void" };

type JsonObject = Readonly<Record<string, unknown>>;

function invalid(path: string, expected: string): Error {
  return new Error(
    `Invalid OpenAPI document of a FuchsiaJS app: "${path}" must be ${expected}.`,
  );
}

function parseObject(value: unknown, path: string): JsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid(path, "an object");
  }
  return value as JsonObject;
}

/** Reads what is at the end of `keys`, each of which has to be there. */
function parseNested(
  value: unknown,
  path: string,
  keys: readonly string[],
): unknown {
  const [key, ...otherKeys] = keys;
  return key === undefined
    ? value
    : parseNested(parseObject(value, path)[key], `${path}.${key}`, otherKeys);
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

function parseField(
  schema: unknown,
  path: string,
  isRequired: boolean,
): TypeIr {
  const type = parseType(schema, path);
  return isRequired || type.kind === "void"
    ? type
    : { kind: "optional", inner: type };
}

function parseFields(schema: JsonObject, path: string): Record<string, TypeIr> {
  const required = parseArray(
    schema.required ?? [],
    `${path}.required`,
    parseString,
  );
  const properties = parseObject(schema.properties, `${path}.properties`);
  return Object.fromEntries(
    Object.entries(properties).map(([name, property]) => [
      name,
      parseField(
        property,
        `${path}.properties.${name}`,
        required.includes(name),
      ),
    ]),
  );
}

function isNullSchema(schema: unknown): boolean {
  return (schema as JsonObject | null)?.type === "null";
}

function parseAnyOf(anyOf: unknown, path: string): TypeIr {
  if (Array.isArray(anyOf) && anyOf.length === 2 && isNullSchema(anyOf[1])) {
    return { kind: "nullable", inner: parseType(anyOf[0], `${path}.0`) };
  }
  return { kind: "union", options: parseArray(anyOf, path, parseType) };
}

/** Leaves out limits such as `minLength` or `pattern`, which types cannot express. */
function parseType(value: unknown, path: string): TypeIr {
  const schema = parseObject(value, path);
  if (schema.not !== undefined) {
    return VOID;
  }
  if (schema.anyOf !== undefined) {
    return parseAnyOf(schema.anyOf, `${path}.anyOf`);
  }
  if (schema.oneOf !== undefined) {
    return {
      kind: "union",
      options: parseArray(schema.oneOf, `${path}.oneOf`, parseType),
    };
  }
  if (schema.const !== undefined) {
    return {
      kind: "literal",
      value: parseLiteral(schema.const, `${path}.const`),
    };
  }
  switch (schema.type) {
    case "string":
      return schema.enum === undefined
        ? { kind: schema.format === "date-time" ? "date" : "string" }
        : {
            kind: "enum",
            values: parseArray(schema.enum, `${path}.enum`, parseString),
          };
    case "integer":
      return { kind: "int" };
    case "number":
    case "boolean":
      return { kind: schema.type };
    case "array":
      return {
        kind: "array",
        element: parseType(schema.items, `${path}.items`),
      };
    case "object":
      return schema.additionalProperties === undefined
        ? { kind: "object", fields: parseFields(schema, path) }
        : {
            kind: "record",
            value: parseType(
              schema.additionalProperties,
              `${path}.additionalProperties`,
            ),
          };
    default:
      throw invalid(`${path}.type`, "a known type");
  }
}

/** It ends up in a comment of the generated file, so it must be nothing but a date. */
function parseSunset(value: unknown, path: string): string {
  const sunset = parseString(value, path);
  if (!ISO_DAY.test(sunset)) {
    throw invalid(path, "a date such as 2027-06-01");
  }
  return sunset;
}

function parseInput(operation: JsonObject, method: OperationMethod, path: string): TypeIr {
  if (method === "POST") {
    const keys = ["requestBody", "content", "application/json", "schema"];
    return parseType(parseNested(operation, path, keys), `${path}.${keys.join(".")}`);
  }
  const parameters = parseArray(
    operation.parameters,
    `${path}.parameters`,
    (value, parameterPath): [string, TypeIr] => {
      const parameter = parseObject(value, parameterPath);
      return [
        parseString(parameter.name, `${parameterPath}.name`),
        parseField(
          parameter.schema,
          `${parameterPath}.schema`,
          parameter.required === true,
        ),
      ];
    },
  );
  return { kind: "object", fields: Object.fromEntries(parameters) };
}

/** Reads the fields of `{ ok, data }` or `{ ok, error, data }`. */
function parseOutcomeFields(schema: unknown, path: string): Record<string, TypeIr> {
  return parseFields(parseObject(schema, path), path);
}

function parseResponseSchema(
  operation: JsonObject,
  status: string,
  path: string,
): { readonly schema: unknown; readonly path: string } {
  const keys = ["responses", status, "content", "application/json", "schema"];
  return {
    schema: parseNested(operation, path, keys),
    path: `${path}.${keys.join(".")}`,
  };
}

function parseOutput(operation: JsonObject, operationPath: string): TypeIr {
  const { schema, path } = parseResponseSchema(operation, "200", operationPath);
  return parseOutcomeFields(schema, path).data ?? VOID;
}

function parseErrors(
  operation: JsonObject,
  operationPath: string,
): Record<string, TypeIr> {
  const responses = parseObject(
    operation.responses,
    `${operationPath}.responses`,
  );
  if (responses["422"] === undefined) {
    return {};
  }
  const response = parseResponseSchema(operation, "422", operationPath);
  const failures = parseArray(
    parseObject(response.schema, response.path).oneOf,
    `${response.path}.oneOf`,
    (failure, path): [string, TypeIr] => {
      const { error, data = VOID } = parseOutcomeFields(failure, path);
      if (error?.kind !== "literal") {
        throw invalid(`${path}.properties.error`, "a constant");
      }
      return [String(error.value), data];
    },
  );
  return Object.fromEntries(failures);
}

function parseOperation(path: string, value: unknown): RpcOperation {
  const itemPath = `paths.${path}`;
  if (!path.startsWith(RPC_PREFIX)) {
    throw invalid(itemPath, `under ${RPC_PREFIX}`);
  }
  const item = parseObject(value, itemPath);
  const method = item.get === undefined ? "POST" : "GET";
  const operationPath = `${itemPath}.${method.toLowerCase()}`;
  const operation = parseObject(item[method.toLowerCase()], operationPath);

  const rpcName = path.slice(RPC_PREFIX.length);
  const dotIndex = rpcName.indexOf(".");
  const sunset = operation["x-sunset"];
  return {
    context: dotIndex === -1 ? "" : rpcName.slice(0, dotIndex),
    name: rpcName.slice(dotIndex + 1),
    method,
    input: parseInput(operation, method, operationPath),
    output: parseOutput(operation, operationPath),
    errors: parseErrors(operation, operationPath),
    ...(sunset !== undefined && {
      sunset: parseSunset(sunset, `${operationPath}.x-sunset`),
    }),
  };
}

/**
 * Reads the operations from the OpenAPI document of a FuchsiaJS app. It checks the
 * document, because the operations are turned into source code.
 */
export function parseOpenApiDocument(value: unknown): RpcOperation[] {
  const { openapi, paths } = parseObject(value, "document");
  if (openapi !== SUPPORTED_VERSION) {
    throw invalid("openapi", SUPPORTED_VERSION);
  }
  return Object.entries(parseObject(paths, "paths")).map(([path, item]) =>
    parseOperation(path, item),
  );
}
