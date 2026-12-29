import type { OperationDefinition } from "../../application/operations/operation";
import { BUILTIN_ERRORS, type BuiltinError } from "../../application/outcome";
import type { AppInfo } from "../../node/app-info";
import type { TypeIr } from "../../schema/type-ir";
import { RATE_LIMITED, TOO_MANY_REQUESTS } from "../rate-limit/rate-limit";
import { STATUS_BY_BUILTIN_ERROR, UNPROCESSABLE_CONTENT } from "../responses/responses";
import { RPC_PREFIX } from "../routes/rpc-route";
import { objectSchema, toJsonSchema, type JsonSchema } from "./json-schema";

interface JsonContent {
  readonly content: { readonly "application/json": { readonly schema: JsonSchema } };
}

interface OpenApiResponse extends JsonContent {
  readonly description: string;
}

interface OpenApiReference {
  readonly $ref: string;
}

interface OpenApiParameter {
  readonly name: string;
  readonly in: "query";
  readonly required: boolean;
  readonly schema: JsonSchema;
}

export interface OpenApiOperation {
  /** `<context>.<operation>`. */
  readonly operationId: string;
  /** The context. */
  readonly tags: readonly string[];
  readonly "x-fuchsia-kind": OperationDefinition["kind"];
  readonly deprecated?: true;
  /** The day on which the operation is planned to be removed. */
  readonly "x-sunset"?: string;
  readonly parameters?: readonly OpenApiParameter[];
  readonly requestBody?: JsonContent & { readonly required: true };
  readonly responses: Readonly<Record<string, OpenApiResponse | OpenApiReference>>;
}

export interface OpenApiDocument {
  readonly openapi: "3.1.0";
  readonly info: { readonly title: string; readonly version: string };
  readonly paths: Readonly<
    Record<string, { readonly get: OpenApiOperation } | { readonly post: OpenApiOperation }>
  >;
  readonly components: { readonly responses: Readonly<Record<string, OpenApiResponse>> };
}

type SharedError = BuiltinError | "rateLimited";

const SHARED_ERROR_DESCRIPTIONS: Readonly<Record<SharedError, string>> = {
  invalidInput: "The input is not valid",
  unauthenticated: "The caller is not signed in",
  forbidden: "The caller may not do this",
  notFound: "Not found, or hidden from the caller",
  conflict: "Something else changed the same data first",
  internal: "Something went wrong in the app",
  rateLimited: "Too many requests. Try again after the seconds in the Retry-After header",
};

const VALIDATION_ISSUES: TypeIr = {
  kind: "object",
  fields: {
    issues: {
      kind: "array",
      element: {
        kind: "object",
        fields: {
          path: {
            kind: "array",
            element: { kind: "union", options: [{ kind: "string" }, { kind: "int" }] },
          },
          code: { kind: "string" },
          message: { kind: "string" },
        },
      },
    },
  },
};

function jsonContent(schema: JsonSchema): JsonContent {
  return { content: { "application/json": { schema } } };
}

function failureSchema(error: string, data: TypeIr): JsonSchema {
  return objectSchema({
    ok: { kind: "literal", value: false },
    error: { kind: "literal", value: error },
    ...withoutVoid({ data }),
  });
}

function withoutVoid(fields: Readonly<Record<string, TypeIr>>): Readonly<Record<string, TypeIr>> {
  return Object.fromEntries(Object.entries(fields).filter(([, type]) => type.kind !== "void"));
}

function sharedResponse(error: SharedError): OpenApiResponse {
  const data = error === "invalidInput" ? VALIDATION_ISSUES : ({ kind: "void" } as const);
  return {
    description: SHARED_ERROR_DESCRIPTIONS[error],
    ...jsonContent(failureSchema(error, data)),
  };
}

const SHARED_ERRORS: readonly (readonly [status: number, error: SharedError])[] = [
  ...BUILTIN_ERRORS.map((error) => [STATUS_BY_BUILTIN_ERROR[error], error] as const),
  [TOO_MANY_REQUESTS, RATE_LIMITED.error],
];

const SHARED_RESPONSES = Object.fromEntries(
  SHARED_ERRORS.map(([, error]) => [error, sharedResponse(error)]),
);

const SHARED_RESPONSE_REFERENCES = Object.fromEntries(
  SHARED_ERRORS.map(([status, error]) => [status, { $ref: `#/components/responses/${error}` }]),
);

function describeInput({
  method,
  schema,
}: OperationDefinition): Pick<OpenApiOperation, "parameters" | "requestBody"> {
  const type = schema.input.toIr();
  if (method === "POST" || type.kind !== "object") {
    return { requestBody: { required: true, ...jsonContent(toJsonSchema(type)) } };
  }
  const { properties = {}, required = [] } = objectSchema(type.fields);
  return {
    parameters: Object.entries(properties).map(([name, property]) => ({
      name,
      in: "query",
      required: required.includes(name),
      schema: property,
    })),
  };
}

function describeResponses({
  schema: { output, errors },
}: OperationDefinition): OpenApiOperation["responses"] {
  const success = objectSchema({
    ok: { kind: "literal", value: true },
    ...withoutVoid({ data: output.toIr() }),
  });
  const failures = Object.entries(errors).map(([name, payload]) =>
    failureSchema(name, payload.toIr()),
  );
  return {
    200: { description: "Success", ...jsonContent(success) },
    ...(failures.length > 0 && {
      [UNPROCESSABLE_CONTENT]: {
        description: "An error that the operation declares",
        ...jsonContent({ oneOf: failures }),
      },
    }),
    ...SHARED_RESPONSE_REFERENCES,
  };
}

function describeOperation(name: string, operation: OperationDefinition): OpenApiOperation {
  const [context = ""] = name.split(".");
  const { kind, sunset } = operation;
  return {
    operationId: name,
    tags: [context],
    "x-fuchsia-kind": kind,
    ...(sunset !== undefined && { deprecated: true, "x-sunset": sunset }),
    ...describeInput(operation),
    responses: describeResponses(operation),
  };
}

/** Describes how to call operations over HTTP, as OpenAPI 3.1. */
export function buildOpenApiDocument(
  operations: Readonly<Record<string, OperationDefinition>>,
  { name: title, version }: AppInfo,
): OpenApiDocument {
  const paths = Object.entries(operations)
    .filter(([, { access }]) => access !== "internal")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, operation]) => {
      const description = describeOperation(name, operation);
      return [
        `${RPC_PREFIX}${name}`,
        operation.method === "GET" ? { get: description } : { post: description },
      ] as const;
    });
  return {
    openapi: "3.1.0",
    info: { title, version },
    paths: Object.fromEntries(paths),
    components: { responses: SHARED_RESPONSES },
  };
}
