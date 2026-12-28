import type { DomainEvent } from "../../domain/events/event";
import { createFail } from "../../domain/results/failures";
import { ok } from "../../domain/results/result";
import { AdapterRegistry } from "../ports/adapter-registry";
import type { PortAdapter, PortKind, PortUses } from "../ports/ports";
import type { SubscriberDelivery } from "../subscribers/subscriber-runner";
import type { TransactionPort } from "../transaction";
import { UnitOfWork } from "../unit-of-work";
import type { SagaDefinition, SagaFailure } from "./saga";
import {
  readMessage,
  sagaNameOf,
  toDelivery,
  type OutgoingDelivery,
  type SagaDefinitions,
  type SagaMessage,
} from "./saga-deliveries";
import { applyEvent, continueWith, sagaIdOf, waitsFor } from "./saga-events";
import {
  completeStep,
  completeUndo,
  failStep,
  findStep,
  notStartedSaga,
  startSaga,
  waitInStep,
  type SagaProgress,
} from "./saga-progress";
import type { SagaRecord, SagaStore } from "./saga-store";
import type { SagaState, StepDefinition } from "./step";
import {
  assertStepResult,
  mergeState,
  parseState,
  restoreEvent,
  restoreFailure,
  toFailure,
} from "./step-result";

/** What a delivery causes. It must be stored in the same transaction. */
export interface SagaOutput {
  readonly events: readonly DomainEvent[];
  readonly deliveries: readonly OutgoingDelivery[];
}

/** Completes the delivery and stores the output in `tx`. */
export type CommitSaga = (tx: unknown, output: SagaOutput) => Promise<void>;

export interface SagaRunnerOptions {
  /** Keyed by `<context>.<name>`. */
  readonly sagas: SagaDefinitions;
  readonly store: SagaStore;
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  readonly transaction: TransactionPort;
}

type AnyUses = Record<string, never>;

interface BoundSaga {
  readonly name: string;
  readonly definition: SagaDefinition;
  readonly uses: Readonly<Record<string, unknown>>;
  readonly usesByStep: ReadonlyMap<string, Readonly<Record<string, unknown>>>;
}

/** Rolls back what a step did before it returned `fail`. */
class StepFailedError extends Error {
  constructor(readonly failure: SagaFailure) {
    super(`Step "${failure.step}" failed with "${failure.error}".`);
    this.name = "StepFailedError";
  }
}

/** Lets sagas progress by one delivery at a time, each in a transaction of its own. */
export class SagaRunner {
  private readonly sagas: ReadonlyMap<string, BoundSaga>;
  private readonly store: SagaStore;
  private readonly adapters: AdapterRegistry;
  private readonly transaction: TransactionPort;

  constructor(options: SagaRunnerOptions) {
    const adapters = new AdapterRegistry(options.adapters);
    this.adapters = adapters;
    this.store = options.store;
    this.transaction = options.transaction;
    this.sagas = new Map(
      Object.entries(options.sagas).map(([name, definition]) => [
        name,
        {
          name,
          definition,
          uses: adapters.bindUses(`Saga "${name}"`, definition.uses),
          usesByStep: new Map(
            definition.steps.map((step) => [
              step.name,
              adapters.bindUses(`Step "${step.name}" of saga "${name}"`, step.uses),
            ]),
          ),
        },
      ]),
    );
  }

  async run(delivery: SubscriberDelivery, commit: CommitSaga): Promise<void> {
    const saga = this.sagaOf(delivery);
    const message = readMessage(delivery);
    if (!message) {
      await this.transaction.run((tx) => this.receiveEvent(saga, delivery.event, tx, commit));
      return;
    }
    try {
      await this.transaction.run((tx) =>
        this.perform(saga, message, { tx, commit, idempotencyKey: delivery.id }),
      );
    } catch (error) {
      if (!(error instanceof StepFailedError)) {
        throw error;
      }
      await this.recordFailure(saga, message, error.failure, commit, { mayHaveHadEffect: false });
    }
  }

  /**
   * Called after the last attempt. Undoes the saga if a step kept throwing. Returns
   * `false` if there is no way on, such as when an undo kept throwing.
   */
  async giveUp(delivery: SubscriberDelivery, commit: CommitSaga): Promise<boolean> {
    const saga = this.sagaOf(delivery);
    const message = readMessage(delivery);
    if (
      message?.task !== "run" ||
      !saga.definition.steps.some(({ name }) => name === message.step)
    ) {
      return false;
    }
    await this.recordFailure(
      saga,
      message,
      { step: message.step, error: "retriesExhausted" },
      commit,
      { mayHaveHadEffect: true },
    );
    return true;
  }

  private sagaOf(delivery: SubscriberDelivery): BoundSaga {
    const name = sagaNameOf(delivery);
    const saga = this.sagas.get(name);
    if (!saga) {
      throw new Error(`Saga "${name}" does not exist.`);
    }
    return saga;
  }

  private async recordFailure(
    { name, definition }: BoundSaga,
    { sagaId, step }: SagaMessage & { readonly sagaId: string },
    failure: SagaFailure,
    commit: CommitSaga,
    options: { readonly mayHaveHadEffect: boolean },
  ): Promise<void> {
    await this.transaction.run(async (tx) => {
      const record = await this.store.load(name, sagaId, tx);
      const progress =
        record?.status === "running" && record.step === step
          ? failStep(definition, record, failure, options)
          : undefined;
      await this.save(progress, [], tx, commit);
    });
  }

  private async save(
    progress: SagaProgress | undefined,
    events: readonly DomainEvent[],
    tx: unknown,
    commit: CommitSaga,
  ): Promise<void> {
    if (!progress) {
      await commit(tx, { events, deliveries: [] });
      return;
    }
    const { record, next } = progress;
    await this.store.save(record, tx);
    const deliveries = next ? [toDelivery(record.saga, record.id, next)] : [];
    await commit(tx, { events, deliveries });
  }

  private async perform(
    saga: BoundSaga,
    { task, sagaId, step }: SagaMessage & { readonly sagaId: string },
    {
      tx,
      commit,
      idempotencyKey,
    }: { readonly tx: unknown; readonly commit: CommitSaga; readonly idempotencyKey: string },
  ): Promise<void> {
    const { definition } = saga;
    const record = await this.store.load(saga.name, sagaId, tx);
    if (!record) {
      throw new Error(`Saga "${saga.name}" has no record for "${sagaId}".`);
    }
    const unitOfWork = new UnitOfWork(tx);
    const progress = await this.nextProgress(saga, record, { task, step }, unitOfWork, {
      state: parseState(definition, record.state),
      idempotencyKey,
    });
    await this.save(progress, unitOfWork.events, tx, commit);
  }

  /** Returns `undefined` for a message that is out of date, such as an old timeout. */
  private async nextProgress(
    saga: BoundSaga,
    record: SagaRecord,
    { task, step: stepName }: SagaMessage,
    unitOfWork: UnitOfWork,
    context: { readonly state: SagaState; readonly idempotencyKey: string },
  ): Promise<SagaProgress | undefined> {
    const { definition } = saga;
    const { status, step: currentStep, toUndo, failure } = record;
    const bind = (uses: PortUses, boundUses: Readonly<Record<string, unknown>> = {}): AnyUses =>
      unitOfWork.bindUses(uses, boundUses, this.adapters) as AnyUses;

    switch (task) {
      case "run": {
        if (status !== "running" || currentStep !== stepName) return undefined;
        const step = findStep(definition, stepName);
        const uses = bind(step.uses, saga.usesByStep.get(stepName));
        return this.runStep(definition, record, step, { ...context, uses });
      }
      case "timeout":
        if (status !== "waiting" || currentStep !== stepName) return undefined;
        return failStep(
          definition,
          record,
          { step: stepName, error: "timedOut" },
          { mayHaveHadEffect: true },
        );
      case "undo": {
        if (status !== "undoing" || toUndo[0] !== stepName) return undefined;
        const step = findStep(definition, stepName);
        await step.undo({ ...context, uses: bind(step.uses, saga.usesByStep.get(stepName)) });
        return completeUndo(definition, record);
      }
      case "onFailed":
        if (status !== "undoing" || toUndo.length > 0 || !failure) return undefined;
        await definition.onFailed({
          ...context,
          uses: bind(definition.uses, saga.uses),
          failure: restoreFailure(definition, failure),
        });
        return { record: { ...record, status: "failed" } };
    }
  }

  private async runStep(
    definition: SagaDefinition,
    record: SagaRecord,
    step: StepDefinition,
    context: {
      readonly state: SagaState;
      readonly idempotencyKey: string;
      readonly uses: AnyUses;
    },
  ): Promise<SagaProgress> {
    const returned = await step.run({ ...context, ok, fail: createFail(step.errors) });
    const result = assertStepResult(step, returned);
    if (!result.ok) {
      throw new StepFailedError(toFailure(step, result));
    }
    const updated = mergeState(definition, record, result);
    if (step.waitFor.length === 0) {
      return completeStep(definition, updated, step);
    }
    const earlyEvent = updated.earlyEvents.find(({ type }) => waitsFor(step, type));
    return earlyEvent
      ? continueWith(definition, updated, step, earlyEvent)
      : waitInStep(updated, step);
  }

  private async receiveEvent(
    { name, definition }: BoundSaga,
    event: DomainEvent,
    tx: unknown,
    commit: CommitSaga,
  ): Promise<void> {
    if (event.type === definition.on.name) {
      await this.start(name, definition, event, tx, commit);
      return;
    }
    const step = definition.steps.find((candidate) => waitsFor(candidate, event.type));
    if (!step) {
      throw new Error(`Saga "${name}" does not handle "${event.type}".`);
    }
    const id = sagaIdOf(step, event);
    const record = await this.loadOrCreate(name, id, tx);
    await this.save(applyEvent(definition, record, step, event), [], tx, commit);
  }

  private async start(
    name: string,
    definition: SagaDefinition,
    event: DomainEvent,
    tx: unknown,
    commit: CommitSaga,
  ): Promise<void> {
    const { payload } = restoreEvent(definition.on, event);
    const state = parseState(definition, definition.initialState(payload));
    const record = await this.loadOrCreate(name, state.id, tx);
    const progress =
      record.status === "notStarted" ? startSaga(definition, { ...record, state }) : undefined;
    await this.save(progress, [], tx, commit);
  }

  private async loadOrCreate(saga: string, id: string, tx: unknown): Promise<SagaRecord> {
    const existing = await this.store.load(saga, id, tx);
    if (existing) {
      return existing;
    }
    const record = notStartedSaga(saga, id);
    if (await this.store.create(record, tx)) {
      return record;
    }
    const createdMeanwhile = await this.store.load(saga, id, tx);
    if (!createdMeanwhile) {
      throw new Error(`Saga "${saga}" "${id}" exists, but could not be loaded.`);
    }
    return createdMeanwhile;
  }
}
