import type { Infer, PlainData, Schema } from "../../schema/t";
import type { DomainEvent } from "../events/event";
import type { DeclaredErrors } from "../results/declared-errors";
import type { ErrorSchemas, Fail } from "../results/failures";
import type { Err, Ok } from "../results/result";
import type { AggregateInvariant } from "./invariants";

/** Every aggregate has an identity, which its repository loads it by. */
export interface AggregateState {
  readonly id: string;
}

/**
 * What every aggregate instance has besides its actions. Only `create()` and
 * `rehydrate()` produce instances, so `save()` rejects a copied or hand-written
 * object.
 */
export interface AggregateInstance<State, Name extends string = string> {
  /** Exists only in types. */
  readonly __aggregate: Name;
  /** The current state. It is frozen, and an action replaces it. */
  readonly state: Readonly<State>;
  readonly version: number;
}

export interface ActionContext<
  State,
  Errors extends ErrorSchemas = ErrorSchemas,
> {
  readonly state: Readonly<State>;
  readonly fail: Fail<Errors>;
  emit(event: DomainEvent): void;
}

export type AggregateActionFn<
  State,
  Errors extends ErrorSchemas = ErrorSchemas,
  Args extends unknown[] = unknown[],
> = (
  ctx: ActionContext<State, Errors>,
  ...args: Args
) => PlainData<State> | Err<Extract<keyof Errors, string>, unknown>;

export type BoundAction<
  State,
  Errors extends ErrorSchemas,
  Fn,
> = Fn extends (ctx: ActionContext<State, Errors>, ...args: infer Args) => infer R
  ? (...args: Args) => Ok<void> | Extract<R, Err<string, unknown>>
  : never;

export type BoundActions<
  State,
  Errors extends ErrorSchemas,
  Actions extends Record<string, AggregateActionFn<State, Errors, never[]>>,
> = {
  readonly [K in keyof Actions]: BoundAction<State, Errors, Actions[K]>;
};

/** An aggregate with its actions as methods, which are the only way to change its state. */
export type AggregateWithActions<
  Name extends string,
  State,
  Errors extends ErrorSchemas,
  Actions extends Record<string, AggregateActionFn<State, Errors, never[]>>,
> = AggregateInstance<State, Name> & BoundActions<State, Errors, Actions>;

export interface AggregateConfig<
  StateSchema extends Schema<AggregateState>,
  Errors extends ErrorSchemas,
  Actions extends Record<string, AggregateActionFn<Infer<StateSchema>, Errors, never[]>>,
> {
  /** Must include an `id`. */
  readonly state: StateSchema;
  /** Error name to payload schema; `{}` for none. */
  readonly errors: Errors;
  /** Checked on every new instance and after every action. A broken invariant throws. */
  readonly invariants?: readonly AggregateInvariant<Infer<StateSchema>>[];
  /** Each returns the next state, or `fail.<errorName>(payload)`. */
  readonly actions: Actions;
}

export interface AggregateDefinition<
  Name extends string,
  State,
  Errors extends ErrorSchemas,
  Actions extends Record<string, AggregateActionFn<State, Errors, never[]>>,
> {
  readonly name: Name;
  readonly state: Schema<State>;
  readonly errors: DeclaredErrors<Errors>;
  create(input: PlainData<State>): AggregateWithActions<Name, State, Errors, Actions>;
  rehydrate(
    input: unknown,
    version: number,
  ): AggregateWithActions<Name, State, Errors, Actions>;
  /** Whether this aggregate produced the instance. */
  owns(instance: unknown): boolean;
  drainEvents(instance: AggregateInstance<State, Name>): readonly DomainEvent[];
}
