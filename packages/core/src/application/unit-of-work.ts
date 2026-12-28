import type { AggregateInstance } from "../domain/aggregates/aggregate-types";
import type { DomainEvent } from "../domain/events/event";
import type { CallContext } from "./call-context";
import { bindPort, type AdapterRegistry } from "./ports/adapter-registry";
import type { PortUses } from "./ports/ports";
import {
  isRepository,
  type RepositoryMethods,
  type RepositoryPort,
  type SaveConflictResult,
  type SaveResult,
} from "./ports/repository";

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

/** One transaction, which saves at most one aggregate and buffers its events. */
export class UnitOfWork {
  private readonly tx: unknown;
  private readonly bufferedEvents: DomainEvent[] = [];
  private rolledBack = false;
  private saveStarted = false;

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

    const save = async (instance: AggregateInstance<unknown, string>): Promise<void> => {
      this.beginSave(repoPort, instance);
      const events = repoPort.aggregate.drainEvents(instance);
      const result: SaveResult = await (rawSave as RepositoryMethods<unknown>["save"])(
        instance,
        events,
      );
      if (isConflictResult(result)) {
        this.rollback();
        throw new RepositoryConflictError(repoPort.name);
      }
      if (!this.rolledBack) {
        this.bufferedEvents.push(...events);
      }
    };

    return new Proxy(bound, {
      get: (target, prop) => (prop === "save" ? save : Reflect.get(target, prop, target)),
    }) as unknown as TBoundMethods;
  }

  /** Binds ports for a call in this transaction. */
  bindUses(
    uses: PortUses,
    adapters: AdapterRegistry,
    context: CallContext,
  ): Record<string, unknown> {
    const implementations = adapters.implementUses(uses, { ...context, tx: this.tx });
    return Object.fromEntries(
      Object.entries(uses).map(([key, targetPort]) => [
        key,
        isRepository(targetPort)
          ? this.bindRepository(targetPort, implementations[key])
          : bindPort(targetPort, implementations[key]),
      ]),
    );
  }

  private beginSave(repoPort: RepositoryPort<unknown, unknown>, instance: unknown): void {
    const { name } = repoPort;
    if (this.rolledBack) {
      throw new RepositoryConflictError(name);
    }
    if (!repoPort.aggregate.owns(instance)) {
      throw new Error(
        `save() requires an instance from ${name}.create() or ${name}.rehydrate().`,
      );
    }
    if (this.saveStarted) {
      throw new Error(
        `Cannot save "${name}": a transaction saves at most one aggregate. Update others from a subscriber.`,
      );
    }
    this.saveStarted = true;
  }
}
