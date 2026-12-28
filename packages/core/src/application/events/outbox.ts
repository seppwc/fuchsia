import type { DomainEvent } from "../../domain/events/event";
import type { EventRecorderPort } from "./event-ports";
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
  /** Stores deliveries in `tx`, the transaction of the command. */
  add(deliveries: readonly SubscriberDelivery[], tx: unknown): Promise<void>;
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

/** Stores a delivery for every subscriber of each event when a command or a subscriber commits. */
export class OutboxRecorder implements EventRecorderPort {
  private readonly subscribers: SubscriberRecord;
  private readonly store: OutboxStore;

  constructor(options: { readonly subscribers: SubscriberRecord; readonly store: OutboxStore }) {
    this.subscribers = options.subscribers;
    this.store = options.store;
  }

  async record(events: readonly DomainEvent[], tx: unknown): Promise<void> {
    const deliveries = planDeliveries(this.subscribers, events);
    if (deliveries.length > 0) {
      await this.store.add(deliveries, tx);
    }
  }
}
