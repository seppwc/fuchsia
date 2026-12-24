import type { Infer, Schema, ValidationIssue } from "../schema/t";
import type { DomainEvent } from "./event";
import { deepFreeze } from "./freeze";
import { err, isErr, ok, type Err, type Ok } from "./result";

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

export interface AggregateInstance<State, Name extends string = string> {
  readonly __aggregate?: Name;
  readonly state: Readonly<State>;
  readonly version: number;
}

export interface AggregateInvariant<State> {
  readonly check: (state: Readonly<State>) => boolean;
  readonly message: string;
  readonly path?: readonly (string | number)[];
}

export type AggregateErrors<Errors extends Record<string, Schema<unknown>>> = Readonly<Errors> & {
  pick<const K extends Extract<keyof Errors, string>>(...keys: K[]): Pick<Readonly<Errors>, K>;
};

export type FailHelpers<Errors extends Record<string, Schema<unknown>>> = {
  readonly [K in Extract<keyof Errors, string>]: (
    data: Infer<Errors[K]>,
  ) => Err<K, Infer<Errors[K]>>;
};

export type FailFn<Errors extends Record<string, Schema<unknown>>> = (<
  K extends Extract<keyof Errors, string>,
>(
  error: K,
  data: Infer<Errors[K]>,
) => Err<K, Infer<Errors[K]>>) &
  FailHelpers<Errors>;

export interface ActionContext<
  State,
  Errors extends Record<string, Schema<unknown>> = Record<string, Schema<unknown>>,
> {
  readonly state: Readonly<State>;
  readonly fail: FailFn<Errors>;
  emit(event: DomainEvent): void;
}

export type AggregateActionFn<
  State,
  Errors extends Record<string, Schema<unknown>> = Record<string, Schema<unknown>>,
  Args extends unknown[] = unknown[],
> = (
  ctx: ActionContext<State, Errors>,
  ...args: Args
) => State | Err<Extract<keyof Errors, string>, unknown>;

export type BoundAction<
  State,
  Errors extends Record<string, Schema<unknown>>,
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
  Errors extends Record<string, Schema<unknown>>,
  Actions extends Record<string, AggregateActionFn<State, Errors, never[]>>,
  Name extends string = string,
> = {
  readonly [K in keyof Actions]: BoundAction<State, Errors, Actions[K], Name>;
};

export interface AggregateConfig<
  StateSchema extends Schema<unknown>,
  Errors extends Record<string, Schema<unknown>>,
  Actions extends Record<string, AggregateActionFn<Infer<StateSchema>, Errors, never[]>>,
> {
  readonly state: StateSchema;
  readonly errors: Errors;
  readonly invariants?: readonly AggregateInvariant<Infer<StateSchema>>[];
  readonly actions: Actions;
}

export type AggregateDefinition<
  Name extends string,
  State,
  Errors extends Record<string, Schema<unknown>>,
  Actions extends Record<string, AggregateActionFn<State, Errors, never[]>>,
> = {
  readonly name: Name;
  readonly state: Schema<State>;
  readonly errors: AggregateErrors<Errors>;
  readonly actions: BoundActions<State, Errors, Actions, Name>;
  create(input: State): AggregateInstance<State, Name>;
  rehydrate(input: unknown, version: number): AggregateInstance<State, Name>;
  drainEvents(instance: AggregateInstance<State, Name>): readonly DomainEvent[];
} & BoundActions<State, Errors, Actions, Name>;

const RESERVED_AGGREGATE_KEYS = new Set([
  "name",
  "state",
  "errors",
  "invariants",
  "actions",
  "create",
  "rehydrate",
  "drainEvents",
]);

const RESERVED_ERROR_KEYS = new Set([
  "pick",
  "name",
  "length",
  "prototype",
  "arguments",
  "caller",
  "call",
  "apply",
  "bind",
]);

const pendingEventsMap = new WeakMap<object, readonly DomainEvent[]>();

export function drainEvents(instance: AggregateInstance<unknown>): readonly DomainEvent[] {
  const events = pendingEventsMap.get(instance);
  if (!events || events.length === 0) {
    return Object.freeze([]);
  }
  pendingEventsMap.delete(instance);
  return events;
}

export function aggregate<
  const Name extends string,
  StateSchema extends Schema<unknown>,
  Errors extends Record<string, Schema<unknown>>,
  Actions extends Record<string, AggregateActionFn<Infer<StateSchema>, Errors, never[]>>,
>(
  name: Name,
  config: AggregateConfig<StateSchema, Errors, Actions>,
): AggregateDefinition<Name, Infer<StateSchema>, Errors, Actions> {
  type State = Infer<StateSchema>;

  for (const key of Object.keys(config.actions)) {
    if (RESERVED_AGGREGATE_KEYS.has(key)) {
      throw new Error(`Aggregate "${name}" cannot define reserved action "${key}"`);
    }
  }

  for (const key of Object.keys(config.errors)) {
    if (RESERVED_ERROR_KEYS.has(key)) {
      throw new Error(`Aggregate "${name}" cannot define reserved error "${key}"`);
    }
  }

  const invariants = config.invariants ?? [];

  function buildInstance(input: unknown, version: number): AggregateInstance<State, Name> {
    const parsed = config.state.parse(input);
    if (!parsed.ok) {
      throw new AggregateValidationError(name, parsed.issues);
    }
    const frozenState = deepFreeze(parsed.value as State);
    const issues: ValidationIssue[] = [];
    for (const invariant of invariants) {
      if (!invariant.check(frozenState)) {
        issues.push({
          path: invariant.path ?? [],
          code: "custom_invariant",
          message: invariant.message,
        });
      }
    }
    if (issues.length > 0) {
      throw new AggregateValidationError(name, issues);
    }
    return Object.freeze({
      state: frozenState,
      version,
    });
  }

  function buildErrors(): AggregateErrors<Errors> {
    const errorMap = { ...config.errors };
    Object.defineProperty(errorMap, "pick", {
      value: <const K extends Extract<keyof Errors, string>>(
        ...keys: K[]
      ): Pick<Readonly<Errors>, K> => {
        const picked: Partial<Record<K, Errors[K]>> = {};
        for (const key of keys) {
          if (!(key in config.errors)) {
            throw new AggregateValidationError(name, [
              { path: ["errors", key], code: "unknown_error", message: `Unknown error "${key}"` },
            ]);
          }
          picked[key] = config.errors[key];
        }
        return Object.freeze(picked) as Pick<Readonly<Errors>, K>;
      },
      enumerable: false,
    });
    return Object.freeze(errorMap) as AggregateErrors<Errors>;
  }

  function createFailFn(): FailFn<Errors> {
    function fail<K extends Extract<keyof Errors, string>>(
      error: K,
      data: Infer<Errors[K]>,
    ): Err<K, Infer<Errors[K]>> {
      const errorSchema = config.errors[error];
      if (!errorSchema) {
        throw new AggregateValidationError(name, [
          { path: ["errors", error], code: "unknown_error", message: `Unknown error "${error}"` },
        ]);
      }
      const parsed = errorSchema.parse(data);
      if (!parsed.ok) {
        throw new AggregateValidationError(name, parsed.issues);
      }
      return err(error, parsed.value as Infer<Errors[K]>);
    }

    for (const errorName of Object.keys(config.errors)) {
      Object.defineProperty(fail, errorName, {
        value: (data: unknown) =>
          fail(
            errorName as Extract<keyof Errors, string>,
            data as Infer<Errors[Extract<keyof Errors, string>]>,
          ),
        enumerable: true,
      });
    }

    return fail as FailFn<Errors>;
  }

  const failFn = createFailFn();
  const boundActions: Record<
    string,
    BoundAction<State, Errors, AggregateActionFn<State, Errors>, Name>
  > = {};

  for (const [actionName, actionFn] of Object.entries(config.actions)) {
    boundActions[actionName] = (
      instance: AggregateInstance<State, Name>,
      ...args: unknown[]
    ) => {
      const emitted: DomainEvent[] = [];
      const ctx: ActionContext<State, Errors> = {
        state: instance.state,
        fail: failFn,
        emit(domainEvent: DomainEvent) {
          emitted.push(Object.isFrozen(domainEvent) ? domainEvent : deepFreeze(domainEvent));
        },
      };

      const outcome = (actionFn as AggregateActionFn<State, Errors>)(ctx, ...args);
      if (isErr(outcome)) {
        return outcome as Err<Extract<keyof Errors, string>, unknown>;
      }

      const nextInstance = buildInstance(outcome, instance.version);
      const priorEvents = pendingEventsMap.get(instance) ?? [];
      const combinedEvents = [...priorEvents, ...emitted];
      if (combinedEvents.length > 0) {
        pendingEventsMap.set(nextInstance, Object.freeze(combinedEvents));
      }
      return ok(nextInstance);
    };
  }

  return {
    ...(boundActions as BoundActions<State, Errors, Actions, Name>),
    name,
    state: config.state as Schema<State>,
    errors: buildErrors(),
    actions: boundActions as BoundActions<State, Errors, Actions, Name>,
    create(input: State): AggregateInstance<State, Name> {
      return buildInstance(input, 0);
    },
    rehydrate(input: unknown, version: number): AggregateInstance<State, Name> {
      if (!Number.isInteger(version) || version < 0) {
        throw new AggregateValidationError(name, [
          { path: ["version"], code: "invalid_version", message: "Expected non-negative integer version" },
        ]);
      }
      return buildInstance(input, version);
    },
    drainEvents(instance: AggregateInstance<State, Name>): readonly DomainEvent[] {
      return drainEvents(instance);
    },
  };
}
