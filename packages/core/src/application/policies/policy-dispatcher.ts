import type { DomainEvent } from "../../domain/events/event";
import type { EventDispatcherPort } from "../events/event-ports";
import type { TransactionPort } from "../transaction";
import { planDeliveries, PolicyRunner, type PolicyRecord } from "./policy-runner";
import type { PortAdapter, PortKind } from "../ports/ports";

export interface PolicyDispatcherOptions {
  /** Keyed by `<context>.<name>`, as returned by `loadContexts()`. */
  readonly policies: PolicyRecord;
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  readonly transaction?: TransactionPort;
  readonly onError?: (error: unknown, event: DomainEvent) => void;
}

/** Runs the policies subscribed to each event once, in memory, one at a time. */
export class PolicyDispatcher implements EventDispatcherPort {
  private readonly policies: PolicyRecord;
  private readonly runner: PolicyRunner;
  private readonly onError?: (error: unknown, event: DomainEvent) => void;

  constructor({ onError, ...options }: PolicyDispatcherOptions) {
    this.policies = options.policies;
    this.runner = new PolicyRunner(options);
    this.onError = onError;
  }

  async dispatch(events: readonly DomainEvent[]): Promise<void> {
    for (const delivery of planDeliveries(this.policies, events)) {
      try {
        await this.runner.run(delivery);
      } catch (error) {
        this.onError?.(error, delivery.event);
      }
    }
  }
}
