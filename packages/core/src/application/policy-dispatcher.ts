import type { DomainEvent } from "../domain/event";
import type { EventDispatcherPort, TransactionPort } from "./operation-executor";
import type { PolicyDefinition } from "./policy";
import { AdapterRegistry, type PortAdapter, type PortKind } from "./ports";
import { UnitOfWork } from "./unit-of-work";

export interface PolicyDispatcherOptions {
  readonly policies: readonly PolicyDefinition[];
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  readonly transaction?: TransactionPort;
  readonly onError?: (error: unknown, event: DomainEvent) => void;
}

interface BoundPolicy {
  readonly policy: PolicyDefinition;
  readonly uses: Record<string, unknown>;
}

/** Runs the policies subscribed to each event, one at a time. */
export class PolicyDispatcher implements EventDispatcherPort {
  private readonly policiesByEvent = new Map<string, BoundPolicy[]>();
  private readonly adapters: AdapterRegistry;
  private readonly transaction?: TransactionPort;
  private readonly onError?: (error: unknown, event: DomainEvent) => void;

  constructor(options: PolicyDispatcherOptions) {
    this.adapters = new AdapterRegistry(options.adapters);
    this.transaction = options.transaction;
    this.onError = options.onError;

    for (const policy of options.policies) {
      const eventName = policy.on.name;
      const uses = this.adapters.bindUses(`Policy on "${eventName}"`, policy.uses);
      const subscribed = this.policiesByEvent.get(eventName) ?? [];
      this.policiesByEvent.set(eventName, [...subscribed, { policy, uses }]);
    }
  }

  async dispatch(events: readonly DomainEvent[]): Promise<void> {
    for (const domainEvent of events) {
      for (const boundPolicy of this.policiesByEvent.get(domainEvent.type) ?? []) {
        try {
          await this.runPolicy(boundPolicy, domainEvent);
        } catch (error) {
          this.onError?.(error, domainEvent);
        }
      }
    }
  }

  private async runPolicy({ policy, uses }: BoundPolicy, event: DomainEvent): Promise<void> {
    const runInTransaction = async (tx: unknown): Promise<void> => {
      const transactionalUses = new UnitOfWork(tx).bindUses(policy.uses, uses, this.adapters);
      await policy.run({ event: event as DomainEvent<string, never>, uses: transactionalUses });
    };
    await (this.transaction
      ? this.transaction.run(runInTransaction)
      : runInTransaction(undefined));
  }
}
