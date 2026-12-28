import type { AggregateInstance } from "../../domain/aggregates/aggregate-types";
import type { DomainEvent } from "../../domain/events/event";
import type { Schema } from "../../schema/t";
import { isPort, type InferPortMethods, type Port } from "./ports";

declare const BOUND_REPOSITORY_METHODS: unique symbol;

export type SaveConflictResult = {
  readonly ok: false;
  readonly error: "conflict";
};

export type SaveResult = void | SaveConflictResult;

/** The type of the aggregate's `id`, so that another entity's ID is a type error. */
export type AggregateId<State> = State extends { readonly id: infer StateId } ? StateId : string;

/** What a repository adapter implements. */
export interface RepositoryMethods<
  State,
  Name extends string = string,
  Instance extends AggregateInstance<State, Name> = AggregateInstance<State, Name>,
> {
  get(id: AggregateId<State>): Promise<Instance | null>;
  save(
    aggregate: Instance,
    tx: unknown,
    events: readonly DomainEvent[],
  ): Promise<SaveResult> | SaveResult;
}

/** What commands and subscribers call. */
export interface CommandRepositoryMethods<
  State,
  Name extends string = string,
  Instance extends AggregateInstance<State, Name> = AggregateInstance<State, Name>,
> {
  get(id: AggregateId<State>): Promise<Instance | null>;
  save(aggregate: Instance): Promise<void>;
}

export interface RepositoryAggregateLike<
  Name extends string = string,
  State = unknown,
  Instance extends AggregateInstance<State, Name> = AggregateInstance<State, Name>,
> {
  readonly name: Name;
  readonly state: Schema<State>;
  rehydrate(input: unknown, version: number): Instance;
  owns(instance: unknown): boolean;
  drainEvents(instance: AggregateInstance<State, Name>): readonly DomainEvent[];
}

export interface RepositoryPort<
  TMethods,
  TBoundMethods = TMethods,
> extends Port<TMethods, "write"> {
  readonly [BOUND_REPOSITORY_METHODS]?: TBoundMethods;
  readonly aggregate: RepositoryAggregateLike<string, unknown>;
  pick<const K extends keyof TMethods & string>(
    ...methods: K[]
  ): RepositoryPort<
    Pick<TMethods, K>,
    Pick<TBoundMethods, Extract<K, keyof TBoundMethods>>
  >;
}

export type InferBoundPortMethods<P> = P extends {
  readonly [BOUND_REPOSITORY_METHODS]?: infer TBound;
}
  ? Exclude<TBound, undefined>
  : InferPortMethods<P>;

export function isRepository(value: unknown): value is RepositoryPort<unknown, unknown> {
  return (
    isPort(value) &&
    value.kind === "write" &&
    "aggregate" in value &&
    typeof (value as { aggregate: unknown }).aggregate === "object" &&
    (value as { aggregate: unknown }).aggregate !== null
  );
}

function createRepositoryInstance<TMethods, TBoundMethods>(
  name: string,
  token: symbol,
  aggregateDef: RepositoryPort<unknown, unknown>["aggregate"],
  allowedMethods?: readonly (keyof TMethods & string)[],
): RepositoryPort<TMethods, TBoundMethods> {
  const allowedSet = allowedMethods ? new Set<string>(allowedMethods) : undefined;

  const instance: RepositoryPort<TMethods, TBoundMethods> = {
    token,
    name,
    kind: "write",
    aggregate: aggregateDef,
    ...(allowedMethods ? { allowedMethods: Object.freeze([...allowedMethods]) } : {}),
    pick<const K extends keyof TMethods & string>(
      ...methods: K[]
    ): RepositoryPort<
      Pick<TMethods, K>,
      Pick<TBoundMethods, Extract<K, keyof TBoundMethods>>
    > {
      if (methods.length === 0) {
        throw new Error(`Repository "${name}".pick() requires at least one method name.`);
      }
      if (allowedSet) {
        for (const method of methods) {
          if (!allowedSet.has(method)) {
            throw new Error(
              `Method "${method}" is not available on narrowed repository "${name}".`,
            );
          }
        }
      }
      const uniqueMethods = Array.from(new Set(methods)) as K[];
      return createRepositoryInstance<
        Pick<TMethods, K>,
        Pick<TBoundMethods, Extract<K, keyof TBoundMethods>>
      >(name, token, aggregateDef, uniqueMethods);
    },
  };

  return Object.freeze(instance);
}

/**
 * Declares the port that loads and saves one aggregate. It only has `get` and
 * `save`; declare every other lookup as a `readPort()`.
 */
export function repository<
  Name extends string,
  State,
  Instance extends AggregateInstance<State, Name> = AggregateInstance<State, Name>,
>(
  aggregateDef: RepositoryAggregateLike<Name, State, Instance>,
): RepositoryPort<
  RepositoryMethods<State, Name, Instance>,
  CommandRepositoryMethods<State, Name, Instance>
> {
  if (
    typeof aggregateDef !== "object" ||
    aggregateDef === null ||
    typeof aggregateDef.name !== "string" ||
    aggregateDef.name.trim().length === 0
  ) {
    throw new Error("repository() requires a valid aggregate definition.");
  }

  return createRepositoryInstance<
    RepositoryMethods<State, Name, Instance>,
    CommandRepositoryMethods<State, Name, Instance>
  >(
    aggregateDef.name,
    Symbol(`repository:${aggregateDef.name}`),
    aggregateDef as RepositoryAggregateLike<string, unknown>,
  );
}
