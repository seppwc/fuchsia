import type { DomainEvent, EventDefinition } from "../../domain/events/event";
import type { ErrorSchemas, Fail } from "../../domain/results/failures";
import type { Err, Ok } from "../../domain/results/result";
import type { Infer, PlainData, Schema } from "../../schema/t";
import { assertErrors, assertHandler, assertSchema, assertUses } from "../definition-checks";
import type { Port, PortKind } from "../ports/ports";
import type { BoundUses, CommandUsesConstraint } from "../ports/uses";
import { toMilliseconds, type Duration } from "./duration";

/** What a saga remembers between its steps. The `id` tells sagas of the same kind apart. */
export interface SagaState {
  readonly id: string;
}

type Ports = Record<string, Port<unknown, PortKind>>;

/** Continues the saga. `changes` are merged into its state. */
export type ContinueSaga<State> = (changes?: Partial<PlainData<State>>) => Ok<unknown>;

type StepResult = Ok<unknown> | Err<string, unknown>;

export interface StepContext<State, Uses> {
  readonly state: Readonly<State>;
  readonly uses: BoundUses<Uses>;
  /**
   * Unique for this saga and step, and the same when it is retried. Pass it to services
   * that can ignore a request they have already handled.
   */
  readonly idempotencyKey: string;
}

export interface StepRunContext<State, Errors extends ErrorSchemas, Uses>
  extends StepContext<State, Uses> {
  readonly ok: ContinueSaga<State>;
  readonly fail: Fail<Errors>;
}

export interface WhenContext<EventName extends string, Payload, State, Errors extends ErrorSchemas> {
  readonly event: DomainEvent<EventName, Readonly<Payload>>;
  readonly state: Readonly<State>;
  readonly ok: ContinueSaga<State>;
  readonly fail: Fail<Errors>;
}

export interface WhenConfig<
  EventName extends string,
  Payload,
  State,
  Errors extends ErrorSchemas,
> {
  /** Returns the `id` of the saga that the event belongs to. */
  readonly id: (payload: Readonly<Payload>) => string;
  /** Decides how the saga goes on. It has no ports, so it cannot cause effects. */
  readonly run: (context: WhenContext<EventName, Payload, State, Errors>) => StepResult;
}

/** An event that a step waits for. */
export interface AwaitedEvent<State = unknown, Errors extends ErrorSchemas = ErrorSchemas> {
  readonly on: EventDefinition<string, unknown>;
  id(payload: unknown): string;
  run(context: WhenContext<string, unknown, State, Errors>): StepResult;
}

/** Continues or fails a step that waits, when `on` happens. */
export type When<State, Errors extends ErrorSchemas> = <EventName extends string, Payload>(
  on: EventDefinition<EventName, Payload>,
  config: WhenConfig<EventName, Payload, State, Errors>,
) => AwaitedEvent<State, Errors>;

function when<EventName extends string, Payload, State, Errors extends ErrorSchemas>(
  on: EventDefinition<EventName, Payload>,
  config: WhenConfig<EventName, Payload, State, Errors>,
): AwaitedEvent<State, Errors> {
  assertHandler("when", "id", config.id);
  assertHandler("when", "run", config.run);
  return Object.freeze({ on, id: config.id, run: config.run }) as unknown as AwaitedEvent<
    State,
    Errors
  >;
}

/** After `run()`, the saga pauses until one of the events happens, or the time is over. */
export type StepWait<State, Errors extends ErrorSchemas> =
  | {
      readonly waitFor: (when: When<State, Errors>) => readonly AwaitedEvent<State, Errors>[];
      /** The step fails with `timedOut` after this time. */
      readonly timeout: Duration;
    }
  | { readonly waitFor?: undefined; readonly timeout?: undefined };

export type StepConfig<
  StateSchema extends Schema<SagaState>,
  Errors extends ErrorSchemas,
  Uses extends Ports,
> = {
  /** The same schema as the `state` of the saga. */
  readonly state: StateSchema;
  /** Error name to payload schema; `{}` for none. */
  readonly errors: Errors;
  readonly uses: Uses & CommandUsesConstraint<Uses>;
  /**
   * Returns `ok(changes)` to go on, or `fail.<errorName>(payload)` to undo the steps
   * before this one. A step that fails must have had no effect. It is retried if it throws.
   */
  readonly run: (
    context: StepRunContext<Infer<StateSchema>, Errors, Uses>,
  ) => Promise<StepResult> | StepResult;
  /**
   * Reverses the step when a later one fails. It also runs when the step timed out or
   * kept throwing, so it must be safe if the step had no effect. `"none"` if there is
   * nothing to reverse.
   */
  readonly undo:
    | "none"
    | ((context: StepContext<Infer<StateSchema>, Uses>) => Promise<unknown> | unknown);
} & StepWait<Infer<StateSchema>, Errors>;

export interface StepDefinition<
  Name extends string = string,
  State = SagaState,
  Errors extends ErrorSchemas = ErrorSchemas,
  Uses extends Ports = Ports,
> {
  readonly kind: "step";
  readonly name: Name;
  readonly state: Schema<State>;
  readonly errors: Readonly<Errors>;
  readonly uses: Readonly<Uses>;
  readonly waitFor: readonly AwaitedEvent[];
  readonly timeoutMs: number | null;
  readonly hasUndo: boolean;
  run(context: StepRunContext<State, Errors, Uses>): Promise<StepResult> | StepResult;
  undo(context: StepContext<State, Uses>): Promise<unknown> | unknown;
}

function resolveTimeoutMs(
  stepName: string,
  waitFor: readonly unknown[],
  timeout: Duration | undefined,
): number | null {
  if (waitFor.length === 0) {
    return null;
  }
  const timeoutMs = timeout === undefined ? 0 : toMilliseconds(timeout);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`Step "${stepName}" waits for events, so it requires a timeout above 0.`);
  }
  return timeoutMs;
}

/**
 * Defines one step of a `saga()`. It runs in its own transaction, which saves at most
 * one aggregate. Running sagas store the name, so do not change it.
 */
export function step<
  const Name extends string,
  StateSchema extends Schema<SagaState>,
  Errors extends ErrorSchemas,
  Uses extends Ports,
>(
  name: Name,
  config: StepConfig<StateSchema, Errors, Uses>,
): StepDefinition<Name, Infer<StateSchema>, Errors, Uses> {
  if (name.trim() === "") {
    throw new Error("step() requires a name.");
  }
  assertSchema("step", "state", config.state);
  assertErrors("step", config.errors);
  assertUses("step", config.uses, "write");
  assertHandler("step", "run", config.run);
  const { undo } = config;
  const waitFor = config.waitFor?.(when) ?? [];
  if (undo !== "none" && typeof undo !== "function") {
    throw new Error(`Step "${name}" requires undo to be a function, or "none".`);
  }

  return Object.freeze({
    kind: "step" as const,
    name,
    state: config.state as unknown as Schema<Infer<StateSchema>>,
    errors: Object.freeze({ ...config.errors }),
    uses: Object.freeze({ ...(config.uses as Uses) }),
    waitFor: Object.freeze([...waitFor]) as unknown as readonly AwaitedEvent[],
    timeoutMs: resolveTimeoutMs(name, waitFor, config.timeout),
    hasUndo: undo !== "none",
    run: config.run,
    undo: undo === "none" ? () => undefined : undo,
  });
}
