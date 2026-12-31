import type { JsonSchema, OpenApiDocument, OpenApiOperation } from "fuchsiajs/runtime";

const DECLARED_ERRORS_STATUS = 422;

/** A type name with its limits, or a structure of them. */
type CompactType =
  | string
  | readonly CompactType[]
  | { readonly [name: string]: CompactType | JsonSchema["const"] };

interface CompactOperation {
  readonly kind: OpenApiOperation["x-fuchsia-kind"];
  readonly method: "GET" | "POST";
  readonly sunset?: string;
  readonly input: CompactType;
  readonly output: CompactType;
  readonly errors?: Readonly<Record<string, CompactType>>;
}

/** Such as `string min=1 max=80`. A pattern can contain spaces, so it comes last. */
function describeScalar(schema: JsonSchema): string {
  const type = schema.type === "integer" ? "int" : schema.type;
  const limits = {
    min: schema.minLength ?? schema.minimum,
    max: schema.maxLength ?? schema.maximum,
    format: schema.format,
    pattern: schema.pattern,
  };
  return [
    schema.format === "date-time" ? "date" : type,
    ...Object.entries(limits)
      .filter(([, limit]) => limit !== undefined && limit !== "date-time")
      .map(([name, limit]) => `${name}=${limit}`),
  ].join(" ");
}

function describeFields({ properties = {}, required = [] }: JsonSchema): CompactType {
  return Object.fromEntries(
    Object.entries(properties).map(([name, schema]) => [
      required.includes(name) ? name : `${name}?`,
      describeType(schema),
    ]),
  );
}

function describeType(schema: JsonSchema | undefined): CompactType {
  if (schema === undefined || schema.not) {
    return "void";
  }
  const options = schema.anyOf ?? schema.oneOf;
  if (options) {
    return { $anyOf: options.map(describeType) };
  }
  if (schema.const !== undefined) {
    return { $literal: schema.const };
  }
  if (schema.enum) {
    return { $enum: schema.enum };
  }
  if (schema.type === "array") {
    return [describeType(schema.items)];
  }
  if (schema.additionalProperties) {
    return { $record: describeType(schema.additionalProperties) };
  }
  return schema.type === "object" ? describeFields(schema) : describeScalar(schema);
}

function responseSchema(
  { responses }: OpenApiOperation,
  status: number,
): JsonSchema | undefined {
  const response = responses[status];
  return response && "content" in response
    ? response.content["application/json"].schema
    : undefined;
}

function describeInput({ parameters = [], requestBody }: OpenApiOperation): CompactType {
  return requestBody
    ? describeType(requestBody.content["application/json"].schema)
    : describeFields({
        properties: Object.fromEntries(parameters.map(({ name, schema }) => [name, schema])),
        required: parameters.filter(({ required }) => required).map(({ name }) => name),
      });
}

function describeErrors(operation: OpenApiOperation): Readonly<Record<string, CompactType>> {
  const failures = responseSchema(operation, DECLARED_ERRORS_STATUS)?.oneOf ?? [];
  return Object.fromEntries(
    failures.map(({ properties = {} }) => [
      String(properties.error?.const),
      describeType(properties.data),
    ]),
  );
}

function describeOperation(
  operation: OpenApiOperation,
  method: CompactOperation["method"],
): CompactOperation {
  const errors = describeErrors(operation);
  const sunset = operation["x-sunset"];
  return {
    kind: operation["x-fuchsia-kind"],
    method,
    ...(sunset !== undefined && { sunset }),
    input: describeInput(operation),
    output: describeType(responseSchema(operation, 200)?.properties?.data),
    ...(Object.keys(errors).length > 0 && { errors }),
  };
}

/** Describes operations in as little text as possible, for coding agents. */
export function createCompactSchema({
  paths,
}: OpenApiDocument): Readonly<Record<string, CompactOperation>> {
  return Object.fromEntries(
    Object.values(paths).map((item) =>
      "get" in item
        ? [item.get.operationId, describeOperation(item.get, "GET")]
        : [item.post.operationId, describeOperation(item.post, "POST")],
    ),
  );
}
