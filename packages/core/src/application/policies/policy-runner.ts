import { randomUUID } from "node:crypto";
import type { DomainEvent } from "../../domain/events/event";
import type { TransactionPort } from "../transaction";
import type { PolicyDefinition } from "./policy";
import { AdapterRegistry } from "../ports/adapter-registry";
import type { PortAdapter, PortKind } from "../ports/ports";
import { UnitOfWork } from "../unit-of-work";

/** One event on its way to one policy. */
export interface PolicyDelivery {
  /** Unique for the event and the policy together, and the same on every attempt. */
  readonly id: string;
  /** `<context>.<name>`, in camelCase. */
  readonly policy: string;
  readonly event: DomainEvent;
}

export type PolicyRecord = Readonly<Record<string, PolicyDefinition>>;

interface BoundPolicy {
  readonly policy: PolicyDefinition;
  readonly uses: Record<string, unknown>;
}

/** Returns a delivery for every policy that subscribes to each event. */
export function planDeliveries(
  policies: PolicyRecord,
  events: readonly DomainEvent[],
): PolicyDelivery[] {
  return events.flatMap((event) => {
    const eventId = randomUUID();
    return Object.entries(policies)
      .filter(([, { on }]) => on.name === event.type)
      .map(([policy]) => ({ id: `${eventId}:${policy}`, policy, event }));
  });
}

/** Runs one policy at a time, each in its own transaction. */
export class PolicyRunner {
  private readonly policies: ReadonlyMap<string, BoundPolicy>;
  private readonly adapters: AdapterRegistry;
  private readonly transaction?: TransactionPort;

  constructor(options: {
    readonly policies: PolicyRecord;
    readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
    readonly transaction?: TransactionPort;
  }) {
    const adapters = new AdapterRegistry(options.adapters);
    this.adapters = adapters;
    this.transaction = options.transaction;
    this.policies = new Map(
      Object.entries(options.policies).map(([name, policy]) => [
        name,
        { policy, uses: adapters.bindUses(`Policy "${name}"`, policy.uses) },
      ]),
    );
  }

  /** `beforeCommit` runs in the transaction of the policy, after it succeeded. */
  async run(
    { id, policy: name, event }: PolicyDelivery,
    beforeCommit?: (tx: unknown) => Promise<void>,
  ): Promise<void> {
    const boundPolicy = this.policies.get(name);
    if (!boundPolicy) {
      throw new Error(`Policy "${name}" does not exist.`);
    }
    const { policy, uses } = boundPolicy;

    const runInTransaction = async (tx: unknown): Promise<void> => {
      await policy.run({
        event: event as DomainEvent<string, never>,
        idempotencyKey: id,
        uses: new UnitOfWork(tx).bindUses(policy.uses, uses, this.adapters),
      });
      await beforeCommit?.(tx);
    };
    await (this.transaction
      ? this.transaction.run(runInTransaction)
      : runInTransaction(undefined));
  }
}
