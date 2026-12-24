import type { AggregateInstance } from "../domain/aggregate";
import type { DomainEvent } from "../domain/event";
import type { Schema } from "../schema/t";
import {
  isPort,
  type InferPortMethods,
  type Port,
  type PortMethodsConstraint,
} from "./ports";

declare const BOUND_REPOSITORY_METHODS: unique symbol;

export type SaveConflictResult = {
  readonly ok: false;
  readonly error: "conflict";
};

export type SaveResult = void | SaveConflictResult;

export interface RepositoryBaseMethods<State, Name extends string = string> {
  get(id: string): Promise<AggregateInstance<State, Name> | null>;
  save(
    aggregate: AggregateInstance<State, Name>,
    tx: unknown,
    events: readonly DomainEvent[],
  ): Promise<SaveResult> | SaveResult;
}

export interface CommandRepositoryMethods<State, Name extends string = string> {
  get(id: string): Promise<AggregateInstance<State, Name> | null>;
  save(aggregate: AggregateInstance<State, Name>): Promise<void>;
}

export type RepositoryMethods<
  State,
  Name extends string = string,
  TExtra = Record<never, never>,
> = RepositoryBaseMethods<State, Name> & TExtra;

export type CommandRepositoryPortMethods<
  State,
  Name extends string = string,
  TExtra = Record<never, never>,
> = CommandRepositoryMethods<State, Name> & TExtra;

export interface RepositoryAggregateLike<
  Name extends string = string,
  State = unknown,
> {
  readonly name: Name;
  readonly state: Schema<State>;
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

export function repository<
  TExtra extends PortMethodsConstraint<TExtra> = Record<never, never>,
  Name extends string = string,
  State = unknown,
>(
  aggregateDef: RepositoryAggregateLike<Name, State>,
): RepositoryPort<
  RepositoryMethods<State, Name, TExtra>,
  CommandRepositoryPortMethods<State, Name, TExtra>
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
    RepositoryMethods<State, Name, TExtra>,
    CommandRepositoryPortMethods<State, Name, TExtra>
  >(
    aggregateDef.name,
    Symbol(`repository:${aggregateDef.name}`),
    aggregateDef as RepositoryAggregateLike<string, unknown>,
  );
}
