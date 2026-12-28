import type { DomainEvent } from "../../domain/events/event";
import type { SagaFailure } from "./saga";

/**
 * `notStarted` sagas have only received events early. `undoing` lasts until every
 * step is undone and `onFailed` has run. `done` and `failed` sagas are over.
 */
export type SagaStatus = "notStarted" | "running" | "waiting" | "undoing" | "done" | "failed";

/** How far a saga is. Everything in it can be stored as JSON. */
export interface SagaRecord {
  /** `<context>.<name>`, in camelCase. */
  readonly saga: string;
  /** Unique together with `saga`. */
  readonly id: string;
  readonly status: SagaStatus;
  readonly state: unknown;
  /** The step that runs or waits. `null` when there is none. */
  readonly step: string | null;
  /** The names of the steps that succeeded, in order. */
  readonly completed: readonly string[];
  /** The names of the steps that are still to be undone, in order. */
  readonly toUndo: readonly string[];
  readonly failure: SagaFailure | null;
  /** Events that happened before the step that waits for them. */
  readonly earlyEvents: readonly DomainEvent[];
}

/** Stores sagas in the database of the outbox. `tx` is the transaction to use. */
export interface SagaStore {
  /** Locks the saga until `tx` ends, so that no other transaction loads it meanwhile. */
  load(saga: string, id: string, tx: unknown): Promise<SagaRecord | null>;
  /**
   * Returns `false`, and stores nothing, if the saga exists. If another transaction is
   * creating it, this waits for that one, and `load` finds the saga afterwards.
   */
  create(record: SagaRecord, tx: unknown): Promise<boolean>;
  /** Replaces the saga with the same `saga` and `id`. */
  save(record: SagaRecord, tx: unknown): Promise<void>;
}
