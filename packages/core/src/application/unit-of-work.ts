import { drainEvents, type AggregateInstance } from "../domain/aggregate";
import type { DomainEvent } from "../domain/event";
import { bindPort, type Port, type PortKind } from "./ports";
import {
  isRepository,
  type RepositoryPort,
  type SaveConflictResult,
  type SaveResult,
} from "./repository";

export class RepositoryConflictError extends Error {
  readonly repositoryName: string;

  constructor(repositoryName: string) {
    super(`Concurrency conflict saving "${repositoryName}".`);
    this.name = "RepositoryConflictError";
    this.repositoryName = repositoryName;
  }
}

function isConflictResult(result: unknown): result is SaveConflictResult {
  return (
    typeof result === "object" &&
    result !== null &&
    "ok" in result &&
    (result as { ok: unknown }).ok === false &&
    "error" in result &&
    (result as { error: unknown }).error === "conflict"
  );
}

export class UnitOfWork {
  private readonly tx: unknown;
  private readonly bufferedEvents: DomainEvent[] = [];
  private rolledBack = false;

  constructor(tx: unknown) {
    this.tx = tx;
  }

  get transaction(): unknown {
    return this.tx;
  }

  get events(): readonly DomainEvent[] {
    if (this.rolledBack) {
      return Object.freeze([]);
    }
    return Object.freeze([...this.bufferedEvents]);
  }

  rollback(): void {
    this.rolledBack = true;
    this.bufferedEvents.length = 0;
  }

  bindRepository<TMethods, TBoundMethods>(
    repoPort: RepositoryPort<TMethods, TBoundMethods>,
    implementation: TMethods,
  ): TBoundMethods {
    const bound = bindPort(repoPort, implementation) as Record<string, unknown>;
    const allowedMethods = repoPort.allowedMethods;
    const canSave = !allowedMethods || allowedMethods.includes("save");

    if (!canSave) {
      return bound as unknown as TBoundMethods;
    }

    const rawSave = bound.save;
    if (typeof rawSave !== "function") {
      throw new Error(
        `Implementation for repository "${repoPort.name}" is missing method "save".`,
      );
    }

    return new Proxy(bound, {
      get: (target, prop) => {
        if (prop === "save") {
          return async (aggregateInstance: AggregateInstance<unknown, string>) => {
            if (this.rolledBack) {
              throw new RepositoryConflictError(repoPort.name);
            }
            const drained = drainEvents(aggregateInstance);
            const result = (await (
              rawSave as (
                agg: AggregateInstance<unknown, string>,
                tx: unknown,
                events: readonly DomainEvent[],
              ) => Promise<SaveResult> | SaveResult
            )(aggregateInstance, this.tx, drained)) as SaveResult;

            if (isConflictResult(result)) {
              this.rollback();
              throw new RepositoryConflictError(repoPort.name);
            }

            if (drained.length > 0 && !this.rolledBack) {
              this.bufferedEvents.push(...drained);
            }
          };
        }
        return Reflect.get(target, prop, target);
      },
    }) as unknown as TBoundMethods;
  }
}

export function bindUnitOfWorkUses(
  usesRecord: Readonly<Record<string, Port<unknown, PortKind>>>,
  prebound: Readonly<Record<string, unknown>>,
  adaptersByToken: ReadonlyMap<symbol, unknown>,
  uow: UnitOfWork,
): Record<string, unknown> {
  const uses: Record<string, unknown> = { ...prebound };
  for (const [key, portDef] of Object.entries(usesRecord)) {
    if (isRepository(portDef)) {
      const impl = adaptersByToken.get(portDef.token);
      uses[key] = uow.bindRepository(portDef, impl);
    }
  }
  return uses;
}
