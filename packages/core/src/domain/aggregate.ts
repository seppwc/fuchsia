import type { Infer, Schema, ValidationIssue } from "../schema/t";
import type { DomainEvent } from "./event";
import { deepFreeze } from "./freeze";
import { createFail, type ErrorSchemas, type Fail } from "./failures";
import { isErr, ok, type Err, type Ok } from "./result";

export class AggregateValidationError extends Error {
  readonly aggregateName: string;
  readonly issues: readonly ValidationIssue[];

  constructor(aggregateName: string, issues: readonly ValidationIssue[]) {
    const summary = issues.map((issue) => issue.message).join("; ");
    super(`Invalid ${aggregateName}: ${summary}`);
    this.name = "AggregateValidationError";
    this.aggregateName = aggregateName;
    this.issues = issues;
  }
}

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

export interface AggregateInvariant<State> {
  readonly check: (state: Readonly<State>) => boolean;
  readonly message: string;
  readonly path?: readonly (string | number)[];
}

export type AggregateErrors<Errors extends ErrorSchemas> = Readonly<Errors> & {
  pick<const K extends Extract<keyof Errors, string>>(...keys: K[]): Pick<Readonly<Errors>, K>;
};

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

const RESERVED_AGGREGATE_KEYS = new Set([
  "name",
  "state",
  "errors",
  "create",
  "rehydrate",
  "owns",
  "drainEvents",
]);

const PICK = "pick";

const pendingEventsByInstance = new WeakMap<object, readonly DomainEvent[]>();

function drainEvents(instance: object): readonly DomainEvent[] {
  const events = pendingEventsByInstance.get(instance) ?? [];
  pendingEventsByInstance.delete(instance);
  return events;
}

function assertNoReservedNames(
  aggregateName: string,
  config: { readonly actions: object; readonly errors: object },
): void {
  for (const key of Object.keys(config.actions)) {
    if (RESERVED_AGGREGATE_KEYS.has(key)) {
      throw new Error(`Aggregate "${aggregateName}" cannot define reserved action "${key}"`);
    }
  }
  if (PICK in config.errors) {
    throw new Error(`Aggregate "${aggregateName}" cannot define reserved error "${PICK}"`);
  }
}

function createPickableErrors<Errors extends ErrorSchemas>(
  aggregateName: string,
  errors: Errors,
): AggregateErrors<Errors> {
  function pick(...keys: string[]): ErrorSchemas {
    return Object.freeze(
      Object.fromEntries(
        keys.map((key) => {
          const schema = errors[key];
          if (!schema) {
            throw new Error(`Aggregate "${aggregateName}" has no error "${key}"`);
          }
          return [key, schema];
        }),
      ),
    );
  }
  const pickable = Object.defineProperty({ ...errors }, PICK, { value: pick, enumerable: false });
  return Object.freeze(pickable) as AggregateErrors<Errors>;
}

function checkInvariants<State>(
  state: Readonly<State>,
  invariants: readonly AggregateInvariant<State>[],
): ValidationIssue[] {
  return invariants
    .filter((invariant) => !invariant.check(state))
    .map(({ path = [], message }) => ({ path, code: "custom_invariant", message }));
}

/**
 * Defines a consistency boundary: state, the errors it can report, and the
 * only actions that may change it. Call actions as `Order.place(order)`.
 */
export function aggregate<
  const Name extends string,
  StateSchema extends Schema<AggregateState>,
  Errors extends ErrorSchemas,
  Actions extends Record<string, AggregateActionFn<Infer<StateSchema>, Errors, never[]>>,
>(
  name: Name,
  config: AggregateConfig<StateSchema, Errors, Actions>,
): AggregateDefinition<Name, Infer<StateSchema>, Errors, Actions> {
  type State = Infer<StateSchema>;
  type Instance = AggregateInstance<State, Name>;

  assertNoReservedNames(name, config);

  const ownInstances = new WeakSet<object>();
  const fail: Fail<Errors> = createFail<Errors>(config.errors);

  function buildInstance(input: unknown, version: number): Instance {
    const parsed = config.state.parse(input);
    if (!parsed.ok) {
      throw new AggregateValidationError(name, parsed.issues);
    }
    const state = deepFreeze(parsed.value as State);
    const issues = checkInvariants(state, config.invariants ?? []);
    if (issues.length > 0) {
      throw new AggregateValidationError(name, issues);
    }
    const instance = Object.freeze({ state, version }) as Instance;
    ownInstances.add(instance);
    return instance;
  }

  function owns(instance: unknown): boolean {
    return typeof instance === "object" && instance !== null && ownInstances.has(instance);
  }

  function bindAction(actionName: string, action: AggregateActionFn<State, Errors>) {
    return (instance: Instance, ...args: unknown[]) => {
      if (!owns(instance)) {
        throw new Error(
          `${name}.${actionName}() requires an instance from ${name}.create(), ${name}.rehydrate(), or another ${name} action.`,
        );
      }

      const emitted: DomainEvent[] = [];
      const outcome = action(
        {
          state: instance.state,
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

      const nextInstance = buildInstance(outcome, instance.version);
      const pendingEvents = [...(pendingEventsByInstance.get(instance) ?? []), ...emitted];
      pendingEventsByInstance.set(nextInstance, Object.freeze(pendingEvents));
      return ok(nextInstance);
    };
  }

  const boundActions = Object.fromEntries(
    Object.entries(config.actions).map(([actionName, action]) => [
      actionName,
      bindAction(actionName, action as AggregateActionFn<State, Errors>),
    ]),
  ) as BoundActions<State, Errors, Actions, Name>;

  return {
    ...boundActions,
    name,
    state: config.state as unknown as Schema<State>,
    errors: createPickableErrors(name, config.errors),
    create: (input: State) => buildInstance(input, 0),
    rehydrate(input: unknown, version: number) {
      if (!Number.isInteger(version) || version < 0) {
        throw new AggregateValidationError(name, [
          {
            path: ["version"],
            code: "invalid_version",
            message: "Expected non-negative integer version",
          },
        ]);
      }
      return buildInstance(input, version);
    },
    owns,
    drainEvents,
  };
}
