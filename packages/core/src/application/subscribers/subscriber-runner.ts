import { randomUUID } from "node:crypto";
import type { DomainEvent } from "../../domain/events/event";
import type { TransactionPort } from "../transaction";
import type { SubscriberDefinition } from "./subscriber";
import { AdapterRegistry } from "../ports/adapter-registry";
import type { PortAdapter, PortKind } from "../ports/ports";
import { UnitOfWork } from "../unit-of-work";

/** One event on its way to one subscriber. */
export interface SubscriberDelivery {
  /** Unique for the event and the subscriber together, and the same on every attempt. */
  readonly id: string;
  /** `<context>.<name>`, in camelCase. */
  readonly subscriber: string;
  readonly event: DomainEvent;
}

export type SubscriberRecord = Readonly<Record<string, SubscriberDefinition>>;

interface BoundSubscriber {
  readonly subscriber: SubscriberDefinition;
  readonly uses: Record<string, unknown>;
}

/** Returns a delivery for every subscriber of each event. */
export function planDeliveries(
  subscribers: SubscriberRecord,
  events: readonly DomainEvent[],
): SubscriberDelivery[] {
  return events.flatMap((event) => {
    const eventId = randomUUID();
    return Object.entries(subscribers)
      .filter(([, { on }]) => on.name === event.type)
      .map(([subscriber]) => ({ id: `${eventId}:${subscriber}`, subscriber, event }));
  });
}

/** Runs one subscriber at a time, each in its own transaction. */
export class SubscriberRunner {
  private readonly subscribers: ReadonlyMap<string, BoundSubscriber>;
  private readonly adapters: AdapterRegistry;
  private readonly transaction?: TransactionPort;

  constructor(options: {
    readonly subscribers: SubscriberRecord;
    readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
    readonly transaction?: TransactionPort;
  }) {
    const adapters = new AdapterRegistry(options.adapters);
    this.adapters = adapters;
    this.transaction = options.transaction;
    this.subscribers = new Map(
      Object.entries(options.subscribers).map(([name, subscriber]) => [
        name,
        { subscriber, uses: adapters.bindUses(`Subscriber "${name}"`, subscriber.uses) },
      ]),
    );
  }

  /**
   * `beforeCommit` runs in the transaction of the subscriber, after it succeeded. It
   * receives the events of the aggregate that the subscriber saved.
   */
  async run(
    { id, subscriber: name, event }: SubscriberDelivery,
    beforeCommit?: (tx: unknown, events: readonly DomainEvent[]) => Promise<void>,
  ): Promise<void> {
    const boundSubscriber = this.subscribers.get(name);
    if (!boundSubscriber) {
      throw new Error(`Subscriber "${name}" does not exist.`);
    }
    const { subscriber, uses } = boundSubscriber;

    const runInTransaction = async (tx: unknown): Promise<void> => {
      const unitOfWork = new UnitOfWork(tx);
      await subscriber.run({
        event: event as DomainEvent<string, never>,
        idempotencyKey: id,
        uses: unitOfWork.bindUses(subscriber.uses, uses, this.adapters),
      });
      await beforeCommit?.(tx, unitOfWork.events);
    };
    await (this.transaction
      ? this.transaction.run(runInTransaction)
      : runInTransaction(undefined));
  }
}
