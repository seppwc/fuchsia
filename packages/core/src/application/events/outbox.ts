import type { DomainEvent } from "../../domain/events/event";
import type { EventRecorderPort } from "./event-ports";
import {
  planSagaDeliveries,
  type OutgoingDelivery,
  type SagaDefinitions,
} from "../sagas/saga-deliveries";
import { planDeliveries, type SubscriberDelivery, type SubscriberRecord } from "../subscribers/subscriber-runner";

/** A delivery that one relay may work on until its lease ends. */
export interface ClaimedDelivery extends SubscriberDelivery {
  /** `1` for the first attempt. It identifies the claim. */
  readonly attempt: number;
}

/**
 * Stores deliveries in the database of the aggregates. `complete`, `retry`, and
 * `abandon` must do nothing when `attempt` is no longer the latest one, because
 * another relay has then claimed the delivery.
 */
export interface OutboxStore {
  /**
   * Stores deliveries in `tx`, the transaction of the command, subscriber, or saga step.
   * One with a `delayMs` must not be claimed before that time has passed.
   */
  add(deliveries: readonly OutgoingDelivery[], tx: unknown): Promise<void>;
  /**
   * Takes the delivery that has been due the longest, increases its `attempt`,
   * and hides it for `leaseMs`. The event payload has been through JSON.
   */
  claim(leaseMs: number): Promise<ClaimedDelivery | null>;
  /** Removes the delivery in `tx`. Returns whether it was still claimed. */
  complete(delivery: ClaimedDelivery, tx: unknown): Promise<boolean>;
  /** Makes the delivery due again after `delayMs`. */
  retry(delivery: ClaimedDelivery, delayMs: number, reason: string): Promise<void>;
  /** Keeps the delivery for inspection, but never returns it from `claim` again. */
  abandon(delivery: ClaimedDelivery, reason: string): Promise<void>;
}

/** Stores a delivery for every saga and subscriber of each event when a command or a subscriber commits. */
export class OutboxRecorder implements EventRecorderPort {
  private readonly subscribers: SubscriberRecord;
  private readonly sagas: SagaDefinitions;
  private readonly store: OutboxStore;

  constructor(options: {
    readonly subscribers: SubscriberRecord;
    readonly sagas?: SagaDefinitions;
    readonly store: OutboxStore;
  }) {
    this.subscribers = options.subscribers;
    this.sagas = options.sagas ?? {};
    this.store = options.store;
  }

  async record(events: readonly DomainEvent[], tx: unknown, requestId: string): Promise<void> {
    const deliveries = [
      ...planSagaDeliveries(this.sagas, events, requestId),
      ...planDeliveries(this.subscribers, events, requestId),
    ];
    if (deliveries.length > 0) {
      await this.store.add(deliveries, tx);
    }
  }
}
