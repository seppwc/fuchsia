import type { JsonSchema, OpenApiDocument, OpenApiOperation } from "fuchsiajs/runtime";

const DECLARED_ERRORS_STATUS = 422;
const NO_DATA: JsonSchema = { not: {} };

export interface DeclaredError {
  readonly name: string;
  readonly data: JsonSchema;
}

/** What the page shows of an operation. */
export interface Operation {
  /** `<context>.<operation>`. */
  readonly name: string;
  readonly context: string;
  readonly kind: OpenApiOperation["x-fuchsia-kind"];
  readonly method: "GET" | "POST";
  /** Relative to the page. */
  readonly url: string;
  readonly sunset?: string;
  readonly input: JsonSchema;
  readonly output: JsonSchema;
  readonly errors: readonly DeclaredError[];
}

function responseSchema({ responses }: OpenApiOperation, status: number): JsonSchema {
  const response = responses[status];
  return response && "content" in response ? response.content["application/json"].schema : {};
}

function inputSchema({ parameters = [], requestBody }: OpenApiOperation): JsonSchema {
  if (requestBody) {
    return requestBody.content["application/json"].schema;
  }
  return {
    type: "object",
    properties: Object.fromEntries(parameters.map(({ name, schema }) => [name, schema])),
    required: parameters.filter(({ required }) => required).map(({ name }) => name),
  };
}

function declaredErrors(operation: OpenApiOperation): DeclaredError[] {
  const failures = responseSchema(operation, DECLARED_ERRORS_STATUS).oneOf ?? [];
  return failures.map(({ properties = {} }) => ({
    name: String(properties.error?.const),
    data: properties.data ?? NO_DATA,
  }));
}

export function readOperations({ paths }: OpenApiDocument): Operation[] {
  return Object.entries(paths).map(([path, item]) => {
    const operation = "get" in item ? item.get : item.post;
    return {
      name: operation.operationId,
      context: operation.tags[0] ?? "",
      kind: operation["x-fuchsia-kind"],
      method: "get" in item ? "GET" : "POST",
      url: path.replace(/^\//, ""),
      sunset: operation["x-sunset"],
      input: inputSchema(operation),
      output: responseSchema(operation, 200).properties?.data ?? NO_DATA,
      errors: declaredErrors(operation),
    };
  });
}
