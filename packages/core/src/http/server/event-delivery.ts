import type { AppOptions } from "../../composition/app";
import type { EventDispatcherPort, EventRecorderPort } from "../../application/events/event-ports";
import { OutboxRecorder } from "../../application/events/outbox";
import { OutboxRelay } from "../../application/events/outbox-relay";
import { PolicyDispatcher } from "../../application/policies/policy-dispatcher";
import type { LoadedContexts } from "../../node/context-loader";

function createPolicyDispatcher(
  policies: LoadedContexts["policies"],
  { adapters, transaction, onError }: Pick<AppOptions, "adapters" | "transaction" | "onError">,
): PolicyDispatcher {
  return new PolicyDispatcher({
    policies,
    adapters,
    transaction,
    onError: (error, domainEvent) =>
      onError?.(error, { name: `policy:${domainEvent.type}`, input: domainEvent }),
  });
}

export interface EventDelivery {
  readonly eventDispatcher: EventDispatcherPort;
  readonly eventRecorder?: EventRecorderPort;
  readonly relay?: OutboxRelay;
}

export function createEventDelivery(
  policies: LoadedContexts["policies"],
  options: Pick<
    AppOptions,
    "adapters" | "transaction" | "onError" | "eventDispatcher" | "outbox"
  >,
): EventDelivery {
  const { adapters, transaction, onError, eventDispatcher, outbox } = options;
  // `app()` rejects an outbox without a transaction.
  if (!outbox || !transaction) {
    return { eventDispatcher: eventDispatcher ?? createPolicyDispatcher(policies, options) };
  }

  const { store } = outbox;
  const eventRecorder = new OutboxRecorder({ policies, store });
  if (outbox.relay === false) {
    return { eventRecorder, eventDispatcher: { dispatch: () => undefined } };
  }
  const relay = new OutboxRelay({
    ...outbox.relay,
    policies,
    store,
    adapters,
    transaction,
    onError: (error, delivery) =>
      onError?.(error, {
        name: delivery ? `policy:${delivery.event.type}` : "outbox",
        input: delivery?.event,
      }),
  });
  return { eventRecorder, eventDispatcher: { dispatch: () => relay.wake() }, relay };
}
