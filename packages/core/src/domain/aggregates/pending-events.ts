import type { DomainEvent } from "../events/event";

const pendingEventsByInstance = new WeakMap<object, readonly DomainEvent[]>();

export function drainEvents(instance: object): readonly DomainEvent[] {
  const events = pendingEventsByInstance.get(instance) ?? [];
  pendingEventsByInstance.delete(instance);
  return events;
}

/** Adds `emitted` after the events of `instance` that are not drained yet. */
export function recordEvents(instance: object, emitted: readonly DomainEvent[]): void {
  const pendingEvents = [...(pendingEventsByInstance.get(instance) ?? []), ...emitted];
  pendingEventsByInstance.set(instance, Object.freeze(pendingEvents));
}
