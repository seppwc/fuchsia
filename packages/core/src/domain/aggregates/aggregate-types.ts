import type { Infer, Schema } from "../../schema/t";
import type { DomainEvent } from "../events/event";
import type { ErrorSchemas, Fail } from "../results/failures";
import type { Err, Ok } from "../results/result";
import type { AggregateErrors } from "./declared-errors";
import type { AggregateInvariant } from "./invariants";

/** Every aggregate has an identity, which its repository loads it by. */
export interface AggregateState {
  readonly id: string;
}

/**
 * Only `create()`, `rehydrate()`, and actions produce instances. A copied or
 * hand-written object is rejected by actions and by `save()`.
 */
export interface AggregateInstance<State, Name extends string = string> {
  /** Exists only in types. */
  readonly __aggregate: Name;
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
) => State | Err<Extract<keyof Errors, string>, unknown>;

export type BoundAction<
  State,
  Errors extends ErrorSchemas,
  Fn,
  Name extends string = string,
> = Fn extends (ctx: ActionContext<State, Errors>, ...args: infer Args) => infer R
  ? (
      instance: AggregateInstance<State, Name>,
      ...args: Args
    ) => Ok<AggregateInstance<State, Name>> | Extract<R, Err<string, unknown>>
  : never;

export type BoundActions<
  State,
  Errors extends ErrorSchemas,
  Actions extends Record<string, AggregateActionFn<State, Errors, never[]>>,
  Name extends string = string,
> = {
  readonly [K in keyof Actions]: BoundAction<State, Errors, Actions[K], Name>;
};

export interface AggregateConfig<
  StateSchema extends Schema<AggregateState>,
  Errors extends ErrorSchemas,
  Actions extends Record<string, AggregateActionFn<Infer<StateSchema>, Errors, never[]>>,
> {
  /** Must include an `id`. */
  readonly state: StateSchema;
  /** Error name to payload schema; `{}` for none. */
  readonly errors: Errors;
  /** Checked on every new instance. A broken invariant throws. */
  readonly invariants?: readonly AggregateInvariant<Infer<StateSchema>>[];
  /** Each returns the next state, or `fail.<errorName>(payload)`. */
  readonly actions: Actions;
}

export type AggregateDefinition<
  Name extends string,
  State,
  Errors extends ErrorSchemas,
  Actions extends Record<string, AggregateActionFn<State, Errors, never[]>>,
> = {
  readonly name: Name;
  readonly state: Schema<State>;
  readonly errors: AggregateErrors<Errors>;
  create(input: State): AggregateInstance<State, Name>;
  rehydrate(input: unknown, version: number): AggregateInstance<State, Name>;
  /** Whether this aggregate produced the instance. */
  owns(instance: unknown): boolean;
  drainEvents(instance: AggregateInstance<State, Name>): readonly DomainEvent[];
} & BoundActions<State, Errors, Actions, Name>;
