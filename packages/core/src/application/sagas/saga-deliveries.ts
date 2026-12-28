import { randomUUID } from "node:crypto";
import type { DomainEvent } from "../../domain/events/event";
import type { SubscriberDelivery } from "../subscribers/subscriber-runner";
import type { SagaDefinition } from "./saga";

export type SagaDefinitions = Readonly<Record<string, SagaDefinition>>;

/** What a saga tells itself to do next, through the outbox. */
export interface SagaMessage {
  readonly task: "run" | "undo" | "timeout" | "onFailed";
  /** Empty for `onFailed`. */
  readonly step: string;
  readonly delayMs?: number;
}

export interface OutgoingDelivery extends SubscriberDelivery {
  /** How long to wait before the first attempt. Defaults to 0. */
  readonly delayMs?: number;
}

/** What a saga causes. The relay adds the request ID of the delivery that it came from. */
export type SagaMessageDelivery = Omit<OutgoingDelivery, "requestId">;

/** Tells deliveries to sagas from those to subscribers, which may have the same name. */
const SAGA_PREFIX = "saga:";
const TASKS: ReadonlySet<string> = new Set<SagaMessage["task"]>([
  "run",
  "undo",
  "timeout",
  "onFailed",
]);

export function isSagaDelivery({ subscriber }: SubscriberDelivery): boolean {
  return subscriber.startsWith(SAGA_PREFIX);
}

export function sagaNameOf({ subscriber }: SubscriberDelivery): string {
  return subscriber.slice(SAGA_PREFIX.length);
}

/** The ID is the same whenever the step is repeated, so it is the idempotency key of the step. */
export function toDelivery(
  saga: string,
  sagaId: string,
  { task, step, delayMs }: SagaMessage,
): SagaMessageDelivery {
  return {
    id: [saga, sagaId, step, task].join(":"),
    subscriber: `${SAGA_PREFIX}${saga}`,
    event: { type: `${SAGA_PREFIX}${task}`, payload: { sagaId, step } },
    ...(delayMs === undefined ? {} : { delayMs }),
  };
}

/** Returns `null` when the delivery carries a domain event. */
export function readMessage({
  event,
}: SubscriberDelivery): (SagaMessage & { readonly sagaId: string }) | null {
  const task = event.type.slice(SAGA_PREFIX.length);
  if (!event.type.startsWith(SAGA_PREFIX) || !TASKS.has(task)) {
    return null;
  }
  const { sagaId, step } = event.payload as { readonly sagaId: string; readonly step: string };
  return { task: task as SagaMessage["task"], sagaId, step };
}

function handles({ on, steps }: SagaDefinition, eventName: string): boolean {
  return (
    on.name === eventName ||
    steps.some(({ waitFor }) => waitFor.some((awaited) => awaited.on.name === eventName))
  );
}

/** Returns a delivery for every saga that each event starts or may continue. */
export function planSagaDeliveries(
  sagas: SagaDefinitions,
  events: readonly DomainEvent[],
  requestId: string,
): OutgoingDelivery[] {
  return events.flatMap((event) => {
    const eventId = randomUUID();
    return Object.entries(sagas)
      .filter(([, definition]) => handles(definition, event.type))
      .map(([name]) => {
        const subscriber = `${SAGA_PREFIX}${name}`;
        return { id: `${eventId}:${subscriber}`, subscriber, event, requestId };
      });
  });
}
