import type { DomainEvent, EventDefinition } from "../../domain/events/event";
import { describeIssues } from "../../domain/results/failures";
import { isErr, isOk, type Err, type Ok } from "../../domain/results/result";
import type { ValidationResult } from "../../schema/t";
import type { SagaDefinition, SagaFailure } from "./saga";
import type { SagaRecord } from "./saga-store";
import type { SagaState, StepDefinition } from "./step";

function valueOf<T>(parsed: ValidationResult<T>, subject: string): T {
  if (!parsed.ok) {
    throw new Error(`${subject} does not match its schema: ${describeIssues(parsed.issues)}`);
  }
  return parsed.value;
}

export function parseState({ state }: SagaDefinition, value: unknown): SagaState {
  return valueOf(state.parse(value), "The state of the saga");
}

export function mergeState(
  definition: SagaDefinition,
  record: SagaRecord,
  result: Ok<unknown>,
): SagaRecord {
  const state = parseState(definition, {
    ...(record.state as object),
    ...(result.value as object | undefined),
  });
  if (state.id !== record.id) {
    throw new Error(`A step cannot change the id of saga "${record.id}".`);
  }
  return { ...record, state };
}

export function assertStepResult(step: StepDefinition, result: unknown): Ok<unknown> | Err {
  if (isOk(result) || (isErr(result) && Object.hasOwn(step.errors, result.error))) {
    return result;
  }
  throw new Error(`Step "${step.name}" must return ok() or one of its errors.`);
}

export function toFailure(step: StepDefinition, { error, data }: Err): SagaFailure {
  return data === undefined ? { step: step.name, error } : { step: step.name, error, data };
}

/** Undoes what JSON did to the payload, such as turning dates into strings. */
export function restoreEvent(
  on: EventDefinition<string, unknown>,
  { type, payload }: DomainEvent,
): DomainEvent {
  return valueOf(on.parse(payload), `Event "${type}"`);
}

/** Undoes what JSON did to the data of the failure, such as turning dates into strings. */
export function restoreFailure({ steps }: SagaDefinition, failure: SagaFailure): SagaFailure {
  const failedStep = steps.find(({ name }) => name === failure.step);
  const schema = failedStep?.errors[failure.error];
  return schema && failure.data !== undefined
    ? { ...failure, data: valueOf(schema.parse(failure.data), `Error "${failure.error}"`) }
    : failure;
}

