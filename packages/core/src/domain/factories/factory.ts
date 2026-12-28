import type { AggregateInstance } from "../aggregates/aggregate-types";
import { recordEvents } from "../aggregates/pending-events";
import type { DomainEvent } from "../events/event";
import { deepFreeze } from "../freeze";
import { createPickableErrors, type DeclaredErrors } from "../results/declared-errors";
import { createFail, type ErrorSchemas, type Fail } from "../results/failures";
import { isErr, ok, type Err, type Ok, type Result } from "../results/result";

/** The part of an aggregate definition that a factory uses. */
interface CreatableAggregate {
  create(input: never): AggregateInstance<unknown>;
}

type CreatableAggregates = Record<string, CreatableAggregate>;

type CreateFunctions<Aggregates extends CreatableAggregates> = {
  readonly [K in keyof Aggregates]: Aggregates[K]["create"];
};

export interface FactoryMethodContext<
  Aggregates extends CreatableAggregates,
  Errors extends ErrorSchemas,
> {
  /** `create()` of each aggregate in `creates`, as `create.Order(state)`. */
  readonly create: CreateFunctions<Aggregates>;
  readonly fail: Fail<Errors>;
  /** Adds an event to the new aggregate, which is dispatched once it is saved. */
  emit(event: DomainEvent): void;
}

export type FactoryMethodFn<
  Aggregates extends CreatableAggregates,
  Errors extends ErrorSchemas,
  Args extends unknown[] = unknown[],
> = (
  ctx: FactoryMethodContext<Aggregates, Errors>,
  ...args: Args
) => AggregateInstance<unknown> | Err<Extract<keyof Errors, string>, unknown>;

type BoundFactoryMethod<Fn> = Fn extends (ctx: never, ...args: infer Args) => infer R
  ? (...args: Args) => Ok<Exclude<R, Err>> | Extract<R, Err>
  : never;

export interface FactoryConfig<
  Aggregates extends CreatableAggregates,
  Errors extends ErrorSchemas,
  Methods extends Record<string, FactoryMethodFn<Aggregates, Errors, never[]>>,
> {
  /** The aggregates that the methods may create. */
  readonly creates: Aggregates;
  /** Error name to payload schema; `{}` for none. */
  readonly errors: Errors;
  /** Each returns a new aggregate, or `fail.<errorName>(payload)`. */
  readonly methods: Methods;
}

export type FactoryDefinition<Name extends string, Errors extends ErrorSchemas, Methods> = {
  readonly name: Name;
  readonly errors: DeclaredErrors<Errors>;
} & { readonly [K in keyof Methods]: BoundFactoryMethod<Methods[K]> };

const RESERVED_METHOD_NAMES = new Set(["name", "errors"]);

/**
 * Defines the ways to create one or more aggregates, with the rules that apply
 * only then. Call its methods as `OrderFactory.fromCart(id, cart)`. The aggregate
 * still checks its own state, and does not know about the factory.
 */
export function factory<
  const Name extends string,
  Aggregates extends CreatableAggregates,
  Errors extends ErrorSchemas,
  Methods extends Record<string, FactoryMethodFn<Aggregates, Errors, never[]>>,
>(
  name: Name,
  config: FactoryConfig<Aggregates, Errors, Methods>,
): FactoryDefinition<Name, Errors, Methods> {
  const errors = createPickableErrors(`Factory "${name}"`, config.errors);
  const fail = createFail<Errors>(config.errors);

  function runMethod(
    methodName: string,
    method: FactoryMethodFn<Aggregates, Errors>,
    args: unknown[],
  ): Result<object> {
    const created = new Set<unknown>();
    const emitted: DomainEvent[] = [];
    const create = Object.fromEntries(
      Object.entries(config.creates).map(([aggregateName, aggregate]) => [
        aggregateName,
        (state: never) => {
          const instance = aggregate.create(state);
          created.add(instance);
          return instance;
        },
      ]),
    ) as CreateFunctions<Aggregates>;

    const outcome = method(
      {
        create,
        fail,
        emit: (domainEvent) => {
          emitted.push(deepFreeze(domainEvent));
        },
      },
      ...args,
    );
    if (isErr(outcome)) {
      return outcome;
    }
    if (!created.has(outcome)) {
      throw new Error(
        `Factory "${name}" method "${methodName}" must return a failure, or an aggregate that it made with "create".`,
      );
    }
    recordEvents(outcome, emitted);
    return ok(outcome);
  }

  const boundMethods = Object.entries(config.methods).map(([methodName, method]) => {
    if (RESERVED_METHOD_NAMES.has(methodName)) {
      throw new Error(`Factory "${name}" cannot define reserved method "${methodName}"`);
    }
    const bound = (...args: unknown[]) =>
      runMethod(methodName, method as FactoryMethodFn<Aggregates, Errors>, args);
    return [methodName, bound] as const;
  });

  return Object.freeze({
    ...Object.fromEntries(boundMethods),
    name,
    errors,
  }) as unknown as FactoryDefinition<Name, Errors, Methods>;
}
