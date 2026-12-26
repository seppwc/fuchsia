import { describeIssues, type ErrorSchemas } from "../domain/results/failures";
import { isErr, isOk, type Err, type Ok } from "../domain/results/result";
import type { Infer, Schema } from "../schema/t";

/** Error names the framework reports itself. Operations and pages cannot declare them. */
export const BUILTIN_ERRORS = Object.freeze([
  "unauthenticated",
  "forbidden",
  "notFound",
  "invalidInput",
  "conflict",
  "internal",
] as const);

export type BuiltinError = (typeof BUILTIN_ERRORS)[number];

export interface Success {
  readonly ok: true;
  readonly data: unknown;
}

export interface Failure {
  readonly ok: false;
  /** A `BuiltinError` or an error the operation or page declares. */
  readonly error: string;
  readonly data?: unknown;
}

export type OperationOutcome = Success | Failure;

export function builtinFailure(error: BuiltinError, data?: unknown): Failure {
  return data === undefined ? { ok: false, error } : { ok: false, error, data };
}

/** Throws when the result is not a valid `ok()` or declared `fail`. */
export function toOutcome(
  definition: {
    readonly output: Schema<unknown>;
    readonly errors: Readonly<ErrorSchemas>;
  },
  result: unknown,
): OperationOutcome {
  if (isOk(result)) {
    const parsedOutput = definition.output.parse(result.value);
    if (!parsedOutput.ok) {
      throw new Error(
        `Output does not match its schema: ${describeIssues(parsedOutput.issues)}`,
      );
    }
    return { ok: true, data: parsedOutput.value };
  }

  if (!isErr(result)) {
    throw new Error("Expected a result from ok() or fail.<error>().");
  }

  const errorSchema = Object.hasOwn(definition.errors, result.error)
    ? definition.errors[result.error]
    : undefined;
  if (!errorSchema) {
    throw new Error(`Returned undeclared error "${result.error}".`);
  }
  const parsedData = errorSchema.parse(result.data);
  if (!parsedData.ok) {
    throw new Error(
      `Payload for error "${result.error}" does not match its schema: ${describeIssues(parsedData.issues)}`,
    );
  }
  return { ok: false, error: result.error, data: parsedData.value };
}

/** What the handler of an operation or a page returns: `ok()` or a declared `fail`. */
export type OperationResult<
  TOutput,
  TErrors extends Record<string, Schema<unknown>>,
> =
  | Ok<TOutput>
  | {
      [K in Extract<keyof TErrors, string>]: Err<K, Infer<TErrors[K]>>;
    }[Extract<keyof TErrors, string>];
