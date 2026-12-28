import type { SagaDefinition, SagaFailure } from "./saga";
import type { SagaMessage } from "./saga-deliveries";
import type { SagaRecord } from "./saga-store";
import type { StepDefinition } from "./step";

/** A saga after a change, and what it has to do next. */
export interface SagaProgress {
  readonly record: SagaRecord;
  readonly next?: SagaMessage;
}

export function notStartedSaga(saga: string, id: string): SagaRecord {
  return {
    saga,
    id,
    status: "notStarted",
    state: null,
    step: null,
    completed: [],
    toUndo: [],
    failure: null,
    earlyEvents: [],
  };
}

export function findStep({ steps }: SagaDefinition, name: string): StepDefinition {
  const found = steps.find((candidate) => candidate.name === name);
  if (!found) {
    throw new Error(`The saga has no step "${name}". Was it renamed while the saga ran?`);
  }
  return found;
}

function enterStep(record: SagaRecord, { name }: StepDefinition): SagaProgress {
  return {
    record: { ...record, status: "running", step: name },
    next: { task: "run", step: name },
  };
}

export function startSaga(definition: SagaDefinition, record: SagaRecord): SagaProgress {
  return enterStep(record, definition.steps[0]!);
}

export function waitInStep(
  record: SagaRecord,
  { name, timeoutMs }: StepDefinition,
): SagaProgress {
  return {
    record: { ...record, status: "waiting" },
    next: { task: "timeout", step: name, delayMs: timeoutMs ?? 0 },
  };
}

export function completeStep(
  { steps }: SagaDefinition,
  record: SagaRecord,
  completedStep: StepDefinition,
): SagaProgress {
  const progressed = { ...record, completed: [...record.completed, completedStep.name] };
  const nextStep = steps[steps.indexOf(completedStep) + 1];
  return nextStep
    ? enterStep(progressed, nextStep)
    : { record: { ...progressed, status: "done", step: null } };
}

function undoNext({ hasOnFailed }: SagaDefinition, record: SagaRecord): SagaProgress {
  const [step] = record.toUndo;
  if (step !== undefined) {
    return { record, next: { task: "undo", step } };
  }
  return hasOnFailed
    ? { record, next: { task: "onFailed", step: "" } }
    : { record: { ...record, status: "failed" } };
}

/** `mayHaveHadEffect` also undoes the step that failed. */
export function failStep(
  definition: SagaDefinition,
  record: SagaRecord,
  failure: SagaFailure,
  { mayHaveHadEffect }: { readonly mayHaveHadEffect: boolean },
): SagaProgress {
  const withEffects = mayHaveHadEffect ? [...record.completed, failure.step] : record.completed;
  // A step that no longer exists stays in the list, so that its undo is reported, not skipped.
  const hasNothingToUndo = new Set(
    definition.steps.filter(({ hasUndo }) => !hasUndo).map(({ name }) => name),
  );
  const toUndo = withEffects.filter((name) => !hasNothingToUndo.has(name)).reverse();
  return undoNext(definition, { ...record, status: "undoing", step: null, failure, toUndo });
}

export function completeUndo(definition: SagaDefinition, record: SagaRecord): SagaProgress {
  return undoNext(definition, { ...record, toUndo: record.toUndo.slice(1) });
}
