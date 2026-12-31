import type { AggregateInstance } from "../domain/aggregates/aggregate-types";
import type { DomainEvent } from "../domain/events/event";
import {
  adapter,
  type Port,
  type PortAdapter,
  type PortKind,
  type PortUses,
} from "../application/ports/ports";
import { isRepository, type RepositoryAggregateLike } from "../application/ports/repository";

export type PortStubs = Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>;
type FakePort = Record<string, (...args: never[]) => unknown>;

export interface RecordedSave {
  readonly state: unknown;
  readonly events: readonly DomainEvent[];
}

function stubMethods(stubs: Readonly<Record<string, unknown>> = {}): FakePort {
  return Object.fromEntries(
    Object.entries(stubs).map(([methodName, stub]) => [
      methodName,
      typeof stub === "function" ? (stub as FakePort[string]) : () => stub,
    ]),
  );
}

/** Whether a run can save an aggregate, so that an example has to tell what is saved. */
export function canSave(uses: PortUses): boolean {
  return Object.values(uses).some(
    (candidate) =>
      isRepository(candidate) &&
      (candidate.allowedMethods === undefined || candidate.allowedMethods.includes("save")),
  );
}

/** Calls a method that has no stub: throws an error that names it. */
function failOnUnstubbedCalls(fake: FakePort, useName: string): FakePort {
  return new Proxy(fake, {
    get: (target, prop) =>
      typeof prop !== "string" || prop in target
        ? Reflect.get(target, prop, target)
        : () => {
            throw new Error(`called unstubbed method "${useName}.${prop}"`);
          },
  });
}

/**
 * Returns a new instance on each call, as a database does, so that an action in
 * one example does not change the instance that another example is given.
 */
function loadFreshInstances(
  stubbedGet: FakePort[string],
  aggregateDef: RepositoryAggregateLike,
): FakePort[string] {
  return async (...args) => {
    const loaded = await stubbedGet(...args);
    if (!aggregateDef.owns(loaded)) {
      return loaded;
    }
    const { state, version } = loaded as AggregateInstance<unknown>;
    return aggregateDef.rehydrate(state, version);
  };
}

/** Stands in for the adapters of one example and records what is saved. */
export class ExampleAdapters {
  recordedSave: RecordedSave | null = null;
  private readonly adaptersByToken = new Map<symbol, PortAdapter<unknown, PortKind>>();

  constructor(usesOfExample: readonly PortUses[], stubs: PortStubs = {}) {
    for (const uses of usesOfExample) {
      this.addFakes(uses, stubs);
    }
  }

  get adapters(): readonly PortAdapter<unknown, PortKind>[] {
    return [...this.adaptersByToken.values()];
  }

  private addFakes(uses: PortUses, stubs: PortStubs): void {
    for (const [useName, targetPort] of Object.entries(uses)) {
      if (!this.adaptersByToken.has(targetPort.token)) {
        const fake = this.createFake(targetPort, stubs[useName]);
        this.adaptersByToken.set(
          targetPort.token,
          adapter(targetPort, failOnUnstubbedCalls(fake, useName)),
        );
      }
    }
  }

  private createFake(
    targetPort: Port<unknown, PortKind>,
    stubs: Readonly<Record<string, unknown>> | undefined,
  ): FakePort {
    const fake = stubMethods(stubs);
    if (!isRepository(targetPort)) {
      return fake;
    }

    const stubbedSave = fake.save as ((...args: unknown[]) => unknown) | undefined;
    const save = async (
      instance: AggregateInstance<unknown>,
      events: readonly DomainEvent[],
    ): Promise<unknown> => {
      const result = await stubbedSave?.(instance, events);
      this.recordedSave = { state: instance.state, events };
      return result;
    };
    return {
      ...fake,
      ...(fake.get ? { get: loadFreshInstances(fake.get, targetPort.aggregate) } : {}),
      save,
    };
  }
}

