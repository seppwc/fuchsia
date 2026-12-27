import type { Infer, PlainData, Schema } from "../../schema/t";
import type { DomainEvent } from "../events/event";
import { deepFreeze } from "../freeze";
import { createFail, type ErrorSchemas, type Fail } from "../results/failures";
import { isErr, ok, type Result } from "../results/result";
import type {
  AggregateActionFn,
  AggregateConfig,
  AggregateDefinition,
  AggregateState,
  AggregateWithActions,
} from "./aggregate-types";
import { createPickableErrors, PICK } from "./declared-errors";
import { AggregateValidationError, checkInvariants } from "./invariants";
import { drainEvents, recordEvents } from "./pending-events";

/** `then` would make `await repository.get(id)` treat the aggregate as a promise. */
const RESERVED_INSTANCE_KEYS = new Set(["state", "version", "then"]);

function assertNoReservedNames(
  aggregateName: string,
  config: { readonly actions: object; readonly errors: object },
): void {
  for (const key of Object.keys(config.actions)) {
    if (RESERVED_INSTANCE_KEYS.has(key)) {
      throw new Error(`Aggregate "${aggregateName}" cannot define reserved action "${key}"`);
    }
  }
  if (PICK in config.errors) {
    throw new Error(`Aggregate "${aggregateName}" cannot define reserved error "${PICK}"`);
  }
}

/**
 * Defines a consistency boundary: state, the errors it can report, and the
 * only actions that may change it. Call actions on an instance, as
 * `order.place()`, and commit the change with `save(order)`.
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
  type Instance = AggregateWithActions<Name, State, Errors, Actions>;

  assertNoReservedNames(name, config);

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

  function runAction(
    instance: object,
    action: AggregateActionFn<State, Errors>,
    args: unknown[],
  ): Result<void> {
    const emitted: DomainEvent[] = [];
    const outcome = action(
      {
        state: stateByInstance.get(instance) as Readonly<State>,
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
    for (const [actionName, action] of Object.entries(config.actions)) {
      // Not enumerable, so that logging or comparing an instance shows only its data.
      Object.defineProperty(instance, actionName, {
        value: (...args: unknown[]) =>
          runAction(instance, action as AggregateActionFn<State, Errors>, args),
      });
    }
    stateByInstance.set(instance, initialState);
    return Object.freeze(instance) as unknown as Instance;
  }

  return {
    name,
    state: config.state as unknown as Schema<State>,
    errors: createPickableErrors(name, config.errors),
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
