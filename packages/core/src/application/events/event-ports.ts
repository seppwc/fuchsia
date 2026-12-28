import type { DomainEvent } from "../../domain/events/event";

export interface EventDispatcherPort {
  /** `requestId` is that of the command that caused the events. */
  dispatch(events: readonly DomainEvent[], requestId: string): Promise<void> | void;
}

/** Stores the events of a command or a subscriber in the same transaction as its aggregate. */
export interface EventRecorderPort {
  /** `requestId` is that of the command that caused the events. */
  record(events: readonly DomainEvent[], tx: unknown, requestId: string): Promise<void>;
}
