import type { EventDispatcherPort, EventRecorderPort } from "../application/events/event-ports";
import { OutboxRecorder } from "../application/events/outbox";
import { OutboxRelay } from "../application/events/outbox-relay";
import { isSagaDelivery } from "../application/sagas/saga-deliveries";
import type { SubscriberDelivery } from "../application/subscribers/subscriber-runner";
import { SubscriberDispatcher } from "../application/subscribers/subscriber-dispatcher";
import type { LoadedContexts } from "../node/context-loader";
import type { AppOptions } from "./app";
import { assertDistinctEvents, type EventUsers } from "./event-names";

function createSubscriberDispatcher(
  subscribers: LoadedContexts["subscribers"],
  {
    adapters,
    transaction,
    onActivity,
    tracing,
    onError,
  }: Pick<AppOptions, "adapters" | "transaction" | "onActivity" | "tracing" | "onError">,
): SubscriberDispatcher {
  return new SubscriberDispatcher({
    subscribers,
    adapters,
    transaction,
    onActivity,
    tracing,
    onError: (error, domainEvent, requestId) =>
      onError?.(error, { name: `subscriber:${domainEvent.type}`, input: domainEvent, requestId }),
  });
}

export interface EventDelivery {
  readonly eventDispatcher: EventDispatcherPort;
  readonly eventRecorder?: EventRecorderPort;
  readonly relay?: OutboxRelay;
}

function nameOf(delivery: SubscriberDelivery): string {
  return isSagaDelivery(delivery) ? delivery.subscriber : `subscriber:${delivery.event.type}`;
}

function assertSagaStore(
  sagas: LoadedContexts["sagas"],
  { sagas: sagaOptions }: Pick<AppOptions, "sagas">,
): void {
  const [sagaName] = Object.keys(sagas);
  if (sagaName !== undefined && !sagaOptions) {
    throw new Error(`Saga "${sagaName}" requires the app options sagas and outbox.`);
  }
}

export function createEventDelivery(
  contexts: EventUsers,
  options: Pick<
    AppOptions,
    | "adapters"
    | "transaction"
    | "onActivity"
    | "tracing"
    | "onError"
    | "eventDispatcher"
    | "outbox"
    | "sagas"
  >,
): EventDelivery {
  const { subscribers, sagas } = contexts;
  assertSagaStore(sagas, options);
  assertDistinctEvents(contexts);
  const { adapters, transaction, onActivity, tracing, onError, eventDispatcher, outbox } = options;
  // `app()` rejects an outbox without a transaction.
  if (!outbox || !transaction) {
    return { eventDispatcher: eventDispatcher ?? createSubscriberDispatcher(subscribers, options) };
  }

  const { store } = outbox;
  const eventRecorder = new OutboxRecorder({ subscribers, sagas, store });
  if (outbox.relay === false) {
    return { eventRecorder, eventDispatcher: { dispatch: () => undefined } };
  }
  const relay = new OutboxRelay({
    ...outbox.relay,
    subscribers,
    sagas,
    store,
    sagaStore: options.sagas?.store,
    adapters,
    transaction,
    onActivity,
    tracing,
    onError: (error, delivery) =>
      onError?.(error, {
        name: delivery ? nameOf(delivery) : "outbox",
        input: delivery?.event,
        ...(delivery ? { requestId: delivery.requestId } : {}),
      }),
  });
  return { eventRecorder, eventDispatcher: { dispatch: () => relay.wake() }, relay };
}
