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

/** What a derived function knows. It has no `fail` or `emit`, because it only answers. */
export interface DerivedContext<State> {
  readonly state: Readonly<State>;
}

export type DerivedFn<State, Args extends unknown[] = unknown[]> = (
  ctx: DerivedContext<State>,
  ...args: Args
) => unknown;

type DerivedFns<State> = Record<string, DerivedFn<State, never[]>>;
export type NoDerived = Record<never, never>;

export type BoundDerived<State, Derived> = {
  readonly [K in keyof Derived]: Derived[K] extends (
    ctx: DerivedContext<State>,
    ...args: infer Args
  ) => infer R
    ? (...args: Args) => R
    : never;
};

export interface ActionContext<
  State,
  Errors extends ErrorSchemas = ErrorSchemas,
  Derived = NoDerived,
> {
  readonly state: Readonly<State>;
  /** The derived functions of the aggregate, about the state before the action. */
  readonly derived: BoundDerived<State, Derived>;
  readonly fail: Fail<Errors>;
  emit(event: DomainEvent): void;
}

type ActionOutcome<State, Errors extends ErrorSchemas> =
  | PlainData<State>
  | Err<Extract<keyof Errors, string>, unknown>;

export type AggregateActionFn<
  State,
  Errors extends ErrorSchemas = ErrorSchemas,
  Args extends unknown[] = unknown[],
  Derived = NoDerived,
> = (
  ctx: ActionContext<State, Errors, Derived>,
  ...args: Args
) => ActionOutcome<State, Errors>;

/**
 * What `aggregate()` infers its actions from. `AggregateConfig` checks their context, because
 * a constraint that names `Derived` would keep TypeScript from inferring it.
 */
export type AggregateActions<State, Errors extends ErrorSchemas> = Record<
  string,
  (ctx: never, ...args: never[]) => ActionOutcome<State, Errors>
>;

export type BoundAction<Fn> = Fn extends (ctx: never, ...args: infer Args) => infer R
  ? (...args: Args) => Ok<void> | Extract<R, Err<string, unknown>>
  : never;

export type BoundActions<Actions> = {
  readonly [K in keyof Actions]: BoundAction<Actions[K]>;
};

/** An aggregate with its actions and derived functions as methods. Only actions change its state. */
export type AggregateWithMethods<
  Name extends string,
  State,
  Actions,
  Derived = NoDerived,
> = AggregateInstance<State, Name> & BoundActions<Actions> & BoundDerived<State, Derived>;

export interface AggregateConfig<
  StateSchema extends Schema<AggregateState>,
  Errors extends ErrorSchemas,
  Actions extends AggregateActions<Infer<StateSchema>, Errors>,
  Derived extends DerivedFns<Infer<StateSchema>> = NoDerived,
> {
  /** Must include an `id`. */
  readonly state: StateSchema;
  /** Error name to payload schema; `{}` for none. */
  readonly errors: Errors;
  /** Checked on every new instance and after every action. A broken invariant throws. */
  readonly invariants?: readonly AggregateInvariant<Infer<StateSchema>>[];
  /**
   * Questions that the state answers, such as `canBeCancelled`. Write them before
   * `actions`, so that TypeScript knows them there.
   */
  readonly derived?: Derived & DerivedFns<Infer<StateSchema>>;
  /** Each returns the next state, or `fail.<errorName>(payload)`. */
  readonly actions: Actions &
    Record<string, AggregateActionFn<Infer<StateSchema>, Errors, never[], Derived>>;
}

export interface AggregateDefinition<
  Name extends string,
  State,
  Errors extends ErrorSchemas,
  Actions extends AggregateActions<State, Errors>,
  Derived = NoDerived,
> {
  readonly name: Name;
  readonly state: Schema<State>;
  readonly errors: DeclaredErrors<Errors>;
  create(input: PlainData<State>): AggregateWithMethods<Name, State, Actions, Derived>;
  rehydrate(
    input: unknown,
    version: number,
  ): AggregateWithMethods<Name, State, Actions, Derived>;
  /** Whether this aggregate produced the instance. */
  owns(instance: unknown): boolean;
  drainEvents(instance: AggregateInstance<State, Name>): readonly DomainEvent[];
}
