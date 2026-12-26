import type { DomainEvent } from "../events/event";

const pendingEventsByInstance = new WeakMap<object, readonly DomainEvent[]>();

export function drainEvents(instance: object): readonly DomainEvent[] {
  const events = pendingEventsByInstance.get(instance) ?? [];
  pendingEventsByInstance.delete(instance);
  return events;
}

/** Moves the undrained events of `previous` to `next`, followed by `emitted`. */
export function carryEvents(
  previous: object,
  next: object,
  emitted: readonly DomainEvent[],
): void {
  const pendingEvents = [...(pendingEventsByInstance.get(previous) ?? []), ...emitted];
  pendingEventsByInstance.set(next, Object.freeze(pendingEvents));
}
