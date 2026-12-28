import type { EventDispatcherPort, EventRecorderPort } from "../application/events/event-ports";
import { OutboxRecorder } from "../application/events/outbox";
import { OutboxRelay } from "../application/events/outbox-relay";
import { SubscriberDispatcher } from "../application/subscribers/subscriber-dispatcher";
import type { LoadedContexts } from "../node/context-loader";
import type { AppOptions } from "./app";

function createSubscriberDispatcher(
  subscribers: LoadedContexts["subscribers"],
  { adapters, transaction, onError }: Pick<AppOptions, "adapters" | "transaction" | "onError">,
): SubscriberDispatcher {
  return new SubscriberDispatcher({
    subscribers,
    adapters,
    transaction,
    onError: (error, domainEvent) =>
      onError?.(error, { name: `subscriber:${domainEvent.type}`, input: domainEvent }),
  });
}

export interface EventDelivery {
  readonly eventDispatcher: EventDispatcherPort;
  readonly eventRecorder?: EventRecorderPort;
  readonly relay?: OutboxRelay;
}

export function createEventDelivery(
  subscribers: LoadedContexts["subscribers"],
  options: Pick<
    AppOptions,
    "adapters" | "transaction" | "onError" | "eventDispatcher" | "outbox"
  >,
): EventDelivery {
  const { adapters, transaction, onError, eventDispatcher, outbox } = options;
  // `app()` rejects an outbox without a transaction.
  if (!outbox || !transaction) {
    return { eventDispatcher: eventDispatcher ?? createSubscriberDispatcher(subscribers, options) };
  }

  const { store } = outbox;
  const eventRecorder = new OutboxRecorder({ subscribers, store });
  if (outbox.relay === false) {
    return { eventRecorder, eventDispatcher: { dispatch: () => undefined } };
  }
  const relay = new OutboxRelay({
    ...outbox.relay,
    subscribers,
    store,
    adapters,
    transaction,
    onError: (error, delivery) =>
      onError?.(error, {
        name: delivery ? `subscriber:${delivery.event.type}` : "outbox",
        input: delivery?.event,
      }),
  });
  return { eventRecorder, eventDispatcher: { dispatch: () => relay.wake() }, relay };
}
