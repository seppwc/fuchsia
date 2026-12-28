import type { DomainEvent } from "../../domain/events/event";

export interface EventDispatcherPort {
  dispatch(events: readonly DomainEvent[]): Promise<void> | void;
}

/** Stores the events of a command or a subscriber in the same transaction as its aggregate. */
export interface EventRecorderPort {
  record(events: readonly DomainEvent[], tx: unknown): Promise<void>;
}
