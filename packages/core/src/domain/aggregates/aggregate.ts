import type { Infer, Schema } from "../../schema/t";
import type { DomainEvent } from "../events/event";
import { deepFreeze } from "../freeze";
import { createFail, type ErrorSchemas, type Fail } from "../results/failures";
import { isErr, ok } from "../results/result";
import type {
  AggregateActionFn,
  AggregateConfig,
  AggregateDefinition,
  AggregateInstance,
  AggregateState,
  BoundActions,
} from "./aggregate-types";
import { createPickableErrors, PICK } from "./declared-errors";
import { AggregateValidationError, checkInvariants } from "./invariants";
import { carryEvents, drainEvents } from "./pending-events";

const RESERVED_AGGREGATE_KEYS = new Set([
  "name",
  "state",
  "errors",
  "create",
  "rehydrate",
  "owns",
  "drainEvents",
]);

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
      carryEvents(instance, nextInstance, emitted);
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
