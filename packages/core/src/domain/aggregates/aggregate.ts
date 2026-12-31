import type { Infer, PlainData, Schema } from "../../schema/t";
import type { DomainEvent } from "../events/event";
import { deepFreeze } from "../freeze";
import { createPickableErrors } from "../results/declared-errors";
import { createFail, type ErrorSchemas, type Fail } from "../results/failures";
import { isErr, ok, type Result } from "../results/result";
import type {
  AggregateActionFn,
  AggregateActions,
  AggregateConfig,
  AggregateDefinition,
  AggregateState,
  AggregateWithMethods,
  BoundDerived,
  DerivedFn,
  NoDerived,
} from "./aggregate-types";
import { AggregateValidationError, checkInvariants } from "./invariants";
import { drainEvents, recordEvents } from "./pending-events";

/** `then` would make `await repository.get(id)` treat the aggregate as a promise. */
const RESERVED_INSTANCE_KEYS = new Set(["state", "version", "then"]);

function assertNoReservedKeys(
  aggregateName: string,
  kind: "action" | "derived function",
  functions: object,
): void {
  for (const key of Object.keys(functions)) {
    if (RESERVED_INSTANCE_KEYS.has(key)) {
      throw new Error(`Aggregate "${aggregateName}" cannot define reserved ${kind} "${key}"`);
    }
  }
}

function assertDistinctNames(aggregateName: string, actions: object, derived: object): void {
  for (const key of Object.keys(derived)) {
    if (Object.hasOwn(actions, key)) {
      throw new Error(
        `Aggregate "${aggregateName}" has both an action and a derived function named "${key}"`,
      );
    }
  }
}

/**
 * Defines a consistency boundary: state, the errors it can report, and the
 * only actions that may change it. Call actions on an instance, as
 * `order.place()`, and commit the change with `save(order)`. Functions in
 * `derived` answer questions about the state, as `order.canBeCancelled()`.
 */
export function aggregate<
  const Name extends string,
  StateSchema extends Schema<AggregateState>,
  Errors extends ErrorSchemas,
  Actions extends AggregateActions<Infer<StateSchema>, Errors>,
  Derived extends Record<string, DerivedFn<Infer<StateSchema>, never[]>> = NoDerived,
>(
  name: Name,
  config: AggregateConfig<StateSchema, Errors, Actions, Derived>,
): AggregateDefinition<Name, Infer<StateSchema>, Errors, Actions, Derived> {
  type State = Infer<StateSchema>;
  type Instance = AggregateWithMethods<Name, State, Actions, Derived>;
  type Action = AggregateActionFn<State, Errors, unknown[], Derived>;

  const derivedFns = config.derived ?? {};
  assertNoReservedKeys(name, "action", config.actions);
  assertNoReservedKeys(name, "derived function", derivedFns);
  assertDistinctNames(name, config.actions, derivedFns);
  const errors = createPickableErrors(`Aggregate "${name}"`, config.errors);

  const stateByInstance = new WeakMap<object, Readonly<State>>();
  const fail: Fail<Errors> = createFail<Errors>(config.errors);

  function validateState(input: unknown): Readonly<State> {
    const parsed = config.state.parse(input);
    if (!parsed.ok) {
      throw new AggregateValidationError(name, parsed.issues);
    }
    const state = deepFreeze(parsed.value as State);
    const issues = checkInvariants(state, config.invariants ?? []);
    if (issues.length > 0) {
      throw new AggregateValidationError(name, issues);
    }
    return state;
  }

  function owns(instance: unknown): boolean {
    return typeof instance === "object" && instance !== null && stateByInstance.has(instance);
  }

  function bindDerived(instance: object): BoundDerived<State, Derived> {
    const bound = Object.entries(derivedFns as Record<string, DerivedFn<State>>).map(
      ([derivedName, derive]) => [
        derivedName,
        (...args: unknown[]) =>
          derive({ state: stateByInstance.get(instance) as Readonly<State> }, ...args),
      ],
    );
    return Object.freeze(Object.fromEntries(bound));
  }

  function runAction(
    instance: object,
    derived: BoundDerived<State, Derived>,
    action: Action,
    args: unknown[],
  ): Result<void> {
    const emitted: DomainEvent[] = [];
    const outcome = action(
      {
        state: stateByInstance.get(instance) as Readonly<State>,
        derived,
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

    stateByInstance.set(instance, validateState(outcome));
    recordEvents(instance, emitted);
    return ok(undefined);
  }

  function buildInstance(input: unknown, version: number): Instance {
    const initialState = validateState(input);
    const instance = {
      get state() {
        return stateByInstance.get(instance) as Readonly<State>;
      },
      version,
    };
    const derived = bindDerived(instance);
    // Not enumerable, so that logging or comparing an instance shows only its data.
    for (const [derivedName, derive] of Object.entries(derived)) {
      Object.defineProperty(instance, derivedName, { value: derive });
    }
    for (const [actionName, action] of Object.entries(config.actions)) {
      Object.defineProperty(instance, actionName, {
        value: (...args: unknown[]) => runAction(instance, derived, action as Action, args),
      });
    }
    stateByInstance.set(instance, initialState);
    return Object.freeze(instance) as unknown as Instance;
  }

  return {
    name,
    state: config.state as unknown as Schema<State>,
    errors,
    create: (input: PlainData<State>) => buildInstance(input, 0),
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
