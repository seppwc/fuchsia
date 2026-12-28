import type { DomainEvent } from "../../domain/events/event";
import { createFail } from "../../domain/results/failures";
import { ok } from "../../domain/results/result";
import type { SagaDefinition } from "./saga";
import { completeStep, failStep, type SagaProgress } from "./saga-progress";
import type { SagaRecord } from "./saga-store";
import type { AwaitedEvent, StepDefinition } from "./step";
import { assertStepResult, mergeState, parseState, restoreEvent, toFailure } from "./step-result";

const ACCEPTS_EVENTS: ReadonlySet<SagaRecord["status"]> = new Set([
  "notStarted",
  "running",
  "waiting",
]);

export function waitsFor({ waitFor }: StepDefinition, eventName: string): boolean {
  return waitFor.some(({ on }) => on.name === eventName);
}

function findAwaited({ name, waitFor }: StepDefinition, eventName: string): AwaitedEvent {
  const awaited = waitFor.find(({ on }) => on.name === eventName);
  if (!awaited) {
    throw new Error(`Step "${name}" does not wait for "${eventName}".`);
  }
  return awaited;
}

/** Returns the `id` of the saga that the event belongs to. */
export function sagaIdOf(step: StepDefinition, event: DomainEvent): string {
  const { on, id } = findAwaited(step, event.type);
  return id(restoreEvent(on, event).payload);
}

/** Lets the event decide how `step`, which waits for it, ends. */
export function continueWith(
  definition: SagaDefinition,
  record: SagaRecord,
  step: StepDefinition,
  event: DomainEvent,
): SagaProgress {
  const { on, run } = findAwaited(step, event.type);
  const returned = run({
    event: restoreEvent(on, event) as DomainEvent<string, never>,
    state: parseState(definition, record.state),
    ok,
    fail: createFail(step.errors),
  });
  const result = assertStepResult(step, returned);
  return result.ok
    ? completeStep(definition, mergeState(definition, record, result), step)
    : failStep(definition, record, toFailure(step, result), { mayHaveHadEffect: false });
}

/** Keeps an event for later if its step does not wait yet. Ignores one that is too late. */
export function applyEvent(
  definition: SagaDefinition,
  record: SagaRecord,
  waitingStep: StepDefinition,
  event: DomainEvent,
): SagaProgress | undefined {
  if (record.status === "waiting" && record.step === waitingStep.name) {
    return continueWith(definition, record, waitingStep, event);
  }
  if (!ACCEPTS_EVENTS.has(record.status) || record.completed.includes(waitingStep.name)) {
    return undefined;
  }
  return { record: { ...record, earlyEvents: [...record.earlyEvents, event] } };
}
