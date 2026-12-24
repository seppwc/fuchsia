import type { DomainEvent } from "../domain/event";
import type { EventDispatcherPort, TransactionPort } from "./operation-executor";
import type { PolicyDefinition } from "./policy";
import { bindPort, type Port, type PortAdapter, type PortKind } from "./ports";
import { isRepository } from "./repository";
import { bindUnitOfWorkUses, UnitOfWork } from "./unit-of-work";

export interface PolicyDispatcherOptions {
  readonly policies: readonly PolicyDefinition[];
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  readonly transaction?: TransactionPort;
  readonly onError?: (error: unknown, event: DomainEvent) => void;
}

interface BoundPolicyEntry {
  readonly policy: PolicyDefinition;
  readonly uses: Record<string, unknown>;
  readonly hasRepositories: boolean;
}

function bindPolicyUses(
  eventName: string,
  usesRecord: Readonly<Record<string, Port<unknown, PortKind>>>,
  adaptersByToken: ReadonlyMap<symbol, unknown>,
): { uses: Record<string, unknown>; hasRepositories: boolean } {
  const uses: Record<string, unknown> = {};
  let hasRepositories = false;
  for (const [key, portDef] of Object.entries(usesRecord)) {
    if (!adaptersByToken.has(portDef.token)) {
      throw new Error(
        `Policy on "${eventName}" requires an adapter for port "${portDef.name}" (uses.${key}).`,
      );
    }
    if (isRepository(portDef)) {
      hasRepositories = true;
    }
    uses[key] = bindPort(portDef, adaptersByToken.get(portDef.token));
  }
  return { uses, hasRepositories };
}

export class PolicyDispatcher implements EventDispatcherPort {
  private readonly policiesByEvent: ReadonlyMap<string, readonly BoundPolicyEntry[]>;
  private readonly adaptersByToken: ReadonlyMap<symbol, unknown>;
  private readonly transaction?: TransactionPort;
  private readonly onError?: (error: unknown, event: DomainEvent) => void;

  constructor(options: PolicyDispatcherOptions) {
    const adaptersByToken = new Map<symbol, unknown>();
    for (const entry of options.adapters ?? []) {
      adaptersByToken.set(entry.port.token, entry.implementation);
    }
    this.adaptersByToken = adaptersByToken;
    this.transaction = options.transaction;

    const grouped = new Map<string, BoundPolicyEntry[]>();
    for (const policyDef of options.policies) {
      const { uses: boundUses, hasRepositories } = bindPolicyUses(
        policyDef.on.name,
        policyDef.uses,
        adaptersByToken,
      );
      const list = grouped.get(policyDef.on.name);
      if (list) {
        list.push({ policy: policyDef, uses: boundUses, hasRepositories });
      } else {
        grouped.set(policyDef.on.name, [
          { policy: policyDef, uses: boundUses, hasRepositories },
        ]);
      }
    }

    this.policiesByEvent = grouped;
    this.onError = options.onError;
  }

  async dispatch(events: readonly DomainEvent[]): Promise<void> {
    for (const domainEvent of events) {
      const entries = this.policiesByEvent.get(domainEvent.type);
      if (!entries || entries.length === 0) {
        continue;
      }

      for (const entry of entries) {
        try {
          const runWithTx = async (tx: unknown): Promise<void> => {
            const uses = entry.hasRepositories
              ? bindUnitOfWorkUses(
                  entry.policy.uses,
                  entry.uses,
                  this.adaptersByToken,
                  new UnitOfWork(tx),
                )
              : entry.uses;
            await entry.policy.run({
              event: domainEvent as DomainEvent<string, Readonly<unknown>>,
              uses,
            });
          };

          if (this.transaction) {
            await this.transaction.run(runWithTx);
          } else {
            await runWithTx(undefined);
          }
        } catch (error) {
          this.onError?.(error, domainEvent);
        }
      }
    }
  }
}
