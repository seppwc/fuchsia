import type { DomainEvent } from "../../domain/events/event";
import type { EventDispatcherPort } from "../events/event-ports";
import { createCallContext } from "../call-context";
import { runActivity, type ActivityHooks } from "../activity";
import type { TransactionPort } from "../transaction";
import { planDeliveries, SubscriberRunner, type SubscriberRecord } from "./subscriber-runner";
import type { PortAdapter, PortKind } from "../ports/ports";

export interface SubscriberDispatcherOptions extends ActivityHooks {
  /** Keyed by `<context>.<name>`, as returned by `loadContexts()`. */
  readonly subscribers: SubscriberRecord;
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  readonly transaction?: TransactionPort;
  readonly onError?: (error: unknown, event: DomainEvent, requestId: string) => void;
}

/** Runs the subscribers of each event once, in memory, one at a time. */
export class SubscriberDispatcher implements EventDispatcherPort {
  private readonly subscribers: SubscriberRecord;
  private readonly runner: SubscriberRunner;
  private readonly activityHooks: ActivityHooks;
  private readonly onError?: (error: unknown, event: DomainEvent, requestId: string) => void;

  constructor({ onError, ...options }: SubscriberDispatcherOptions) {
    this.subscribers = options.subscribers;
    this.runner = new SubscriberRunner(options);
    this.activityHooks = options;
    this.onError = onError;
  }

  /** The command has committed, so its client cannot abort the subscribers by disconnecting. */
  async dispatch(events: readonly DomainEvent[], requestId: string): Promise<void> {
    const context = createCallContext({ requestId });
    for (const delivery of planDeliveries(this.subscribers, events, requestId)) {
      const { subscriber: name, event } = delivery;
      const reportError = (error: unknown) => this.onError?.(error, event, requestId);
      try {
        await runActivity(
          this.activityHooks,
          reportError,
          { kind: "subscriber", name, requestId, event: event.type },
          () => this.runner.run(delivery, context),
          () => "ok",
        );
      } catch (error) {
        reportError(error);
      }
    }
  }
}
