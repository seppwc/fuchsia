import type { FailFn } from "../domain/aggregate";
import { err, isErr, isOk, type Err } from "../domain/result";
import type { Infer, Schema, ValidationIssue } from "../schema/t";
import type { OperationDefinition } from "./operation";
import type { RpcErrorOutcome, RpcOutcome } from "./operation-executor";

export function invalidInputOutcome(
  issues: readonly ValidationIssue[],
): Extract<RpcErrorOutcome, { status: 400 }> {
  return {
    status: 400,
    body: {
      ok: false,
      error: "invalidInput",
      data: { issues },
    },
  };
}

export function createOperationFailFn<Errors extends Record<string, Schema<unknown>>>(
  errors: Readonly<Errors>,
): FailFn<Errors> {
  function fail<K extends Extract<keyof Errors, string>>(
    error: K,
    data: Infer<Errors[K]>,
  ): Err<K, Infer<Errors[K]>> {
    const errorSchema = Object.prototype.hasOwnProperty.call(errors, error)
      ? errors[error]
      : undefined;
    if (!errorSchema) {
      throw new Error(`Undeclared operation error "${error}".`);
    }
    const parsed = errorSchema.parse(data);
    if (!parsed.ok) {
      throw new Error(`Invalid error payload for "${error}".`);
    }
    return err(error, parsed.value as Infer<Errors[K]>);
  }

  for (const errorName of Object.keys(errors)) {
    Object.defineProperty(fail, errorName, {
      value: (data: unknown) =>
        fail(
          errorName as Extract<keyof Errors, string>,
          data as Infer<Errors[Extract<keyof Errors, string>]>,
        ),
      enumerable: true,
    });
  }

  return fail as FailFn<Errors>;
}

function invalidResultError(summary: string, issues: readonly ValidationIssue[]): Error {
  const details = issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
  return new Error(`${summary}: ${details.join("; ")}`);
}

/** Throws when the result is not a valid `ok()` or declared `fail()`. */
export function mapOperationOutcome(
  operation: Pick<OperationDefinition, "output" | "errors">,
  result: unknown,
): RpcOutcome {
  if (isOk(result)) {
    const parsedOutput = operation.output.parse(result.value);
    if (!parsedOutput.ok) {
      throw invalidResultError("Output does not match its schema", parsedOutput.issues);
    }
    return { status: 200, body: { ok: true, data: parsedOutput.value } };
  }

  if (isErr(result)) {
    const errorSchema = Object.prototype.hasOwnProperty.call(operation.errors, result.error)
      ? operation.errors[result.error]
      : undefined;
    if (!errorSchema) {
      throw new Error(`Returned undeclared error "${result.error}".`);
    }
    const parsedErrorData = errorSchema.parse(result.data);
    if (!parsedErrorData.ok) {
      throw invalidResultError(
        `Payload for error "${result.error}" does not match its schema`,
        parsedErrorData.issues,
      );
    }
    return {
      status: 422,
      body: { ok: false, error: result.error, data: parsedErrorData.value },
    };
  }

  throw new Error("Expected a result from ok() or fail().");
}
