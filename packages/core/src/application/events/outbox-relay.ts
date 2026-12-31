import type { DomainEvent } from "../../domain/events/event";
import { startTimedCall } from "../call-context";
import { logError } from "../error-log";
import { runActivity, type Activity, type ActivityHooks } from "../activity";
import type { TransactionPort } from "../transaction";
import { OutboxRecorder, type ClaimedDelivery, type OutboxStore } from "./outbox";
import {
  isSagaDelivery,
  readMessage,
  sagaNameOf,
  type SagaDefinitions,
} from "../sagas/saga-deliveries";
import { SagaRunner, type SagaOutput } from "../sagas/saga-runner";
import type { SagaStore } from "../sagas/saga-store";
import { SubscriberRunner, type SubscriberRecord } from "../subscribers/subscriber-runner";
import type { PortAdapter, PortKind } from "../ports/ports";

export interface RelaySettings {
  /** How often to look for deliveries that other processes stored. Defaults to 1 second. */
  readonly pollIntervalMs?: number;
  /** How long a subscriber may take before another relay may run it. Defaults to 1 minute. */
  readonly leaseMs?: number;
  /** Defaults to 15, which takes about 3 hours. */
  readonly maxAttempts?: number;
  /**
   * How many subscribers and saga steps may run at once. Defaults to 1. Each needs a transaction of
   * its own, and so a database connection. Events may then be handled in another order.
   */
  readonly concurrency?: number;
}

export interface OutboxRelayOptions extends RelaySettings, ActivityHooks {
  /** Keyed by `<context>.<name>`, as returned by `loadContexts()`. */
  readonly subscribers: SubscriberRecord;
  /** Keyed by `<context>.<name>`, as returned by `loadContexts()`. */
  readonly sagas?: SagaDefinitions;
  readonly store: OutboxStore;
  /** Required with `sagas`. */
  readonly sagaStore?: SagaStore;
  readonly transaction: TransactionPort;
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  /**
   * Called for every failed attempt, and without a delivery when the store fails. By
   * default, errors are written to stderr.
   */
  readonly onError?: (error: unknown, delivery?: ClaimedDelivery) => void;
}

/** Reported when a delivery failed for the last time. `cause` is the last error. */
export class DeliveryAbandonedError extends Error {
  readonly delivery: ClaimedDelivery;

  constructor(delivery: ClaimedDelivery, cause: unknown) {
    super(
      `Gave up on delivering "${delivery.event.type}" to subscriber "${delivery.subscriber}" (${delivery.id}).`,
      { cause },
    );
    this.name = "DeliveryAbandonedError";
    this.delivery = delivery;
  }
}

const DEFAULT_POLL_INTERVAL_MS = 1_000;
const DEFAULT_LEASE_MS = 60_000;
const DEFAULT_MAX_ATTEMPTS = 15;
const DEFAULT_CONCURRENCY = 1;
const FIRST_RETRY_DELAY_MS = 1_000;
const MAX_RETRY_DELAY_MS = 3_600_000;

function retryDelayMs(attempt: number): number {
  return Math.min(FIRST_RETRY_DELAY_MS * 2 ** (attempt - 1), MAX_RETRY_DELAY_MS);
}

function assertPositiveInteger(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`OutboxRelay option ${name} must be a positive integer.`);
  }
  return value;
}

function logDeliveryError(error: unknown, delivery?: ClaimedDelivery): void {
  logError(error, { name: delivery?.subscriber ?? "outbox", requestId: delivery?.requestId });
}

function describeAttempt(delivery: ClaimedDelivery): Activity {
  const { subscriber, event, requestId, attempt } = delivery;
  const about = { requestId, event: event.type, attempt };
  if (!isSagaDelivery(delivery)) {
    return { kind: "subscriber", name: subscriber, ...about };
  }
  const step = readMessage(delivery)?.step;
  return { kind: "saga", name: sagaNameOf(delivery), ...about, ...(step ? { step } : {}) };
}

function createSagaRunner(options: OutboxRelayOptions): SagaRunner | undefined {
  const { sagas = {}, sagaStore, adapters, transaction } = options;
  if (Object.keys(sagas).length === 0) {
    return undefined;
  }
  if (!sagaStore) {
    throw new Error("OutboxRelay requires a sagaStore to run sagas.");
  }
  return new SagaRunner({ sagas, store: sagaStore, adapters, transaction });
}

/**
 * Runs subscribers and sagas from an outbox, at least once each. Several relays can share an
 * outbox. Changes that a subscriber makes in its transaction happen exactly once,
 * and the events of an aggregate it saves go into the outbox in that transaction.
 */
export class OutboxRelay {
  private readonly subscribers: SubscriberRecord;
  private readonly store: OutboxStore;
  private readonly recorder: OutboxRecorder;
  private readonly runner: SubscriberRunner;
  private readonly sagaRunner?: SagaRunner;
  private readonly activityHooks: ActivityHooks;
  private readonly onError: NonNullable<OutboxRelayOptions["onError"]>;
  private readonly pollIntervalMs: number;
  private readonly leaseMs: number;
  private readonly maxAttempts: number;
  private readonly concurrency: number;

  private running?: Promise<void>;
  private stopping = false;
  private hasNewDeliveries = false;
  private endWait?: () => void;

  constructor(options: OutboxRelayOptions) {
    this.subscribers = options.subscribers;
    this.store = options.store;
    this.recorder = new OutboxRecorder(options);
    this.runner = new SubscriberRunner(options);
    this.sagaRunner = createSagaRunner(options);
    this.activityHooks = options;
    this.onError = options.onError ?? logDeliveryError;
    this.pollIntervalMs = assertPositiveInteger(
      "pollIntervalMs",
      options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
    );
    this.leaseMs = assertPositiveInteger("leaseMs", options.leaseMs ?? DEFAULT_LEASE_MS);
    this.maxAttempts = assertPositiveInteger(
      "maxAttempts",
      options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    );
    this.concurrency = assertPositiveInteger(
      "concurrency",
      options.concurrency ?? DEFAULT_CONCURRENCY,
    );
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.stopping = false;
    this.running = this.relayUntilStopped();
  }

  /** Resolves once every subscriber that is running has finished. */
  async stop(): Promise<void> {
    this.stopping = true;
    this.endWait?.();
    await this.running;
    this.running = undefined;
  }

  /** Looks for deliveries now, instead of after the poll interval. */
  wake(): void {
    this.hasNewDeliveries = true;
    this.endWait?.();
  }

  private async relayUntilStopped(): Promise<void> {
    const running = new Set<Promise<boolean>>();
    while (!this.stopping) {
      this.hasNewDeliveries = false;
      const delivery = await this.claimNext();
      if (!delivery) {
        await this.waitForDeliveries();
        continue;
      }

      const handling = this.handle(delivery).finally(() => running.delete(handling));
      running.add(handling);
      const isStoreWorking = running.size < this.concurrency || (await Promise.race(running));
      if (!isStoreWorking) {
        await this.waitForDeliveries();
      }
    }
    await Promise.all(running);
  }

  /** Returns `null` when there is nothing to do now. */
  private async claimNext(): Promise<ClaimedDelivery | null> {
    try {
      return await this.store.claim(this.leaseMs);
    } catch (error) {
      this.onError(error);
      return null;
    }
  }

  /** Returns `false` when the store failed. */
  private async handle(delivery: ClaimedDelivery): Promise<boolean> {
    try {
      await this.attempt(delivery);
      // It may have caused other deliveries, such as the next step of a saga.
      this.wake();
      return true;
    } catch (error) {
      this.onError(error);
      return false;
    }
  }

  private async attempt(delivery: ClaimedDelivery): Promise<void> {
    // Only possible if the last attempt ended the process or outlived its lease.
    if (delivery.attempt > this.maxAttempts) {
      await this.giveUp(delivery, new Error("The last attempt did not finish."));
      return;
    }
    try {
      await runActivity(
        this.activityHooks,
        (error) => this.onError(error, delivery),
        describeAttempt(delivery),
        () => this.deliver(delivery),
        () => "ok",
      );
    } catch (error) {
      if (delivery.attempt === this.maxAttempts) {
        await this.giveUp(delivery, error);
        return;
      }
      this.onError(error, delivery);
      await this.store.retry(delivery, retryDelayMs(delivery.attempt), String(error));
    }
  }

  private async deliver(delivery: ClaimedDelivery): Promise<void> {
    const context = startTimedCall(delivery, this.leaseMs);
    if (isSagaDelivery(delivery)) {
      await this.sagaRunnerFor(delivery).run(delivery, context, (tx, output) =>
        this.commit(delivery, tx, output),
      );
      return;
    }
    await this.runner.run({ ...delivery, event: this.restoreEvent(delivery) }, context, (tx, events) =>
      this.commit(delivery, tx, { events, deliveries: [] }),
    );
  }

  private sagaRunnerFor({ subscriber }: ClaimedDelivery): SagaRunner {
    if (!this.sagaRunner) {
      throw new Error(`"${subscriber}" does not exist.`);
    }
    return this.sagaRunner;
  }

  /** Completes the delivery in `tx`, and stores what it caused. */
  private async commit(
    delivery: ClaimedDelivery,
    tx: unknown,
    { events, deliveries }: SagaOutput,
  ): Promise<void> {
    if (!(await this.store.complete(delivery, tx))) {
      throw new Error(`The lease of delivery ${delivery.id} ended before its subscriber did.`);
    }
    await this.recorder.record(events, tx, delivery.requestId);
    if (deliveries.length > 0) {
      const { requestId } = delivery;
      await this.store.add(
        deliveries.map((caused) => ({ ...caused, requestId })),
        tx,
      );
    }
  }

  private async giveUp(delivery: ClaimedDelivery, cause: unknown): Promise<void> {
    this.onError(new DeliveryAbandonedError(delivery, cause), delivery);
    const isSagaUndone =
      this.sagaRunner !== undefined &&
      isSagaDelivery(delivery) &&
      (await this.sagaRunner.giveUp(delivery, (tx, output) => this.commit(delivery, tx, output)));
    if (!isSagaUndone) {
      await this.store.abandon(delivery, String(cause));
    }
  }

  /** Undoes what JSON did to the payload, such as turning dates into strings. */
  private restoreEvent({ subscriber, event }: ClaimedDelivery): DomainEvent {
    const parsed = this.subscribers[subscriber]?.on.parse(event.payload);
    if (!parsed) {
      throw new Error(`Subscriber "${subscriber}" does not exist.`);
    }
    if (!parsed.ok) {
      const issues = parsed.issues.map(({ message }) => message).join("; ");
      throw new Error(`Stored event "${event.type}" no longer matches its schema: ${issues}`);
    }
    return parsed.value;
  }

  private async waitForDeliveries(): Promise<void> {
    if (this.stopping || this.hasNewDeliveries) {
      return;
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, this.pollIntervalMs);
      this.endWait = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    this.endWait = undefined;
  }
}
