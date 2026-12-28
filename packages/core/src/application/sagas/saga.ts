import type { DomainEvent, EventDefinition } from "../../domain/events/event";
import type { ErrorSchemas } from "../../domain/results/failures";
import type { Infer, PlainData, Schema } from "../../schema/t";
import { assertExamples, assertHandler, assertSchema, assertUses } from "../definition-checks";
import type { ExampleGiven } from "../examples";
import type { Port, PortKind } from "../ports/ports";
import type { CommandUsesConstraint } from "../ports/uses";
import type { SagaState, StepContext, StepDefinition } from "./step";

type Ports = Record<string, Port<unknown, PortKind>>;

/** Failures that the framework causes itself. Steps cannot declare them. */
export const SAGA_ERRORS = Object.freeze(["timedOut", "retriesExhausted"] as const);

export type SagaError = (typeof SAGA_ERRORS)[number];

/** Why a saga was undone. */
export interface SagaFailure {
  /** The step that failed. */
  readonly step: string;
  /** An error that the step declares, or a `SagaError`. */
  readonly error: string;
  readonly data?: unknown;
}

// `any` accepts steps with any errors and ports, whose handlers take narrower contexts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyStep<State = any> = StepDefinition<string, State, any, any>;

type StepErrors<Steps extends readonly AnyStep[]> = {
  [Index in keyof Steps]: Extract<keyof Steps[Index]["errors"], string>;
}[number];

type UnionToIntersection<Union> = (
  Union extends unknown ? (value: Union) => void : never
) extends (value: infer Intersection) => void
  ? Intersection
  : never;

type AllUses<Steps extends readonly AnyStep[], Uses> = UnionToIntersection<
  Steps[number]["uses"] | Uses
>;

export type SagaExampleExpect<State, Steps extends readonly AnyStep[] = readonly AnyStep[]> =
  /** Every step succeeded, and this is the last state. */
  | { readonly state: PlainData<State> }
  /** A step failed, and these were undone, in this order. */
  | {
      readonly error: StepErrors<Steps> | "timedOut";
      readonly undone: readonly Steps[number]["name"][];
    };

export interface SagaExample<Payload, State, Steps extends readonly AnyStep[], Uses> {
  readonly name: string;
  /** The payload of the event that starts the saga. */
  readonly start: PlainData<Payload>;
  /** Port stubs for all steps, by their name in `uses`. */
  readonly given?: ExampleGiven<AllUses<Steps, Uses>, "public">;
  /** The events that happen afterwards. If the saga still waits then, it times out. */
  readonly events?: readonly DomainEvent[];
  readonly expect: SagaExampleExpect<State, Steps>;
}

export interface SagaFailedContext<State, Uses> extends StepContext<State, Uses> {
  readonly failure: SagaFailure;
}

export interface SagaConfig<
  EventName extends string,
  Payload,
  StateSchema extends Schema<SagaState>,
  Steps extends readonly AnyStep<Infer<StateSchema>>[],
  Uses extends Ports,
> {
  /** The event that starts the saga. */
  readonly on: EventDefinition<EventName, Payload>;
  /** Must include an `id`. An event for an `id` that already has a saga starts no other. */
  readonly state: StateSchema;
  /** Maps the event to the first state. It must be pure. */
  readonly initialState: (payload: Readonly<Payload>) => PlainData<Infer<StateSchema>>;
  /** Run from first to last. When one fails, those before it are undone from last to first. */
  readonly steps: Steps;
  /** The ports of `onFailed`; `{}` for none. */
  readonly uses: Uses & CommandUsesConstraint<Uses>;
  /** Runs once every step is undone. */
  readonly onFailed?: (
    context: SagaFailedContext<Infer<StateSchema>, Uses>,
  ) => Promise<unknown> | unknown;
  readonly examples: readonly SagaExample<Payload, Infer<StateSchema>, Steps, Uses>[];
}

export interface SagaDefinition {
  readonly kind: "saga";
  readonly on: EventDefinition<string, unknown>;
  readonly state: Schema<SagaState>;
  readonly steps: readonly StepDefinition[];
  readonly uses: Readonly<Ports>;
  /** The errors of all steps. */
  readonly errors: Readonly<ErrorSchemas>;
  readonly hasOnFailed: boolean;
  readonly examples: readonly SagaExample<unknown, unknown, readonly AnyStep[], Ports>[];
  initialState(payload: unknown): unknown;
  onFailed(context: SagaFailedContext<SagaState, Ports>): Promise<unknown> | unknown;
}

function findDuplicate(names: readonly string[]): string | undefined {
  return names.find((name, index) => names.indexOf(name) !== index);
}

function assertSteps(steps: readonly AnyStep[], state: unknown): void {
  if (!Array.isArray(steps) || steps.length === 0) {
    throw new Error("saga() requires at least one step.");
  }
  const repeatedStep = findDuplicate(steps.map(({ name }) => name));
  if (repeatedStep !== undefined) {
    throw new Error(`saga() has more than one step "${repeatedStep}".`);
  }
  for (const { name, state: stepState, errors } of steps) {
    if (stepState !== state) {
      throw new Error(`Step "${name}" must use the same state schema as its saga.`);
    }
    const reservedError = SAGA_ERRORS.find((error) => error in errors);
    if (reservedError !== undefined) {
      throw new Error(`Step "${name}" cannot declare the reserved error "${reservedError}".`);
    }
  }
}

function assertEachEventOnce(on: { readonly name: string }, steps: readonly AnyStep[]): void {
  const eventNames = steps.flatMap(({ waitFor }) => waitFor.map((awaited) => awaited.on.name));
  const repeatedEvent = findDuplicate([on.name, ...eventNames]);
  if (repeatedEvent !== undefined) {
    throw new Error(`saga() uses the event "${repeatedEvent}" more than once.`);
  }
}

export function isSaga(value: unknown): value is SagaDefinition {
  return typeof value === "object" && value !== null && (value as { kind?: unknown }).kind === "saga";
}

/**
 * A process of several steps, which are undone if a later one fails. It starts after
 * the command that caused `on` has committed. It requires an outbox and a saga store.
 */
export function saga<
  EventName extends string,
  Payload,
  StateSchema extends Schema<SagaState>,
  const Steps extends readonly AnyStep<Infer<StateSchema>>[],
  Uses extends Ports,
>(config: SagaConfig<EventName, Payload, StateSchema, Steps, Uses>): SagaDefinition {
  const { on, state, steps, uses, onFailed, examples } = config;
  assertHandler("saga", "on.parse", on?.parse);
  assertSchema("saga", "state", state);
  assertHandler("saga", "initialState", config.initialState);
  assertSteps(steps, state);
  assertEachEventOnce(on, steps);
  assertUses("saga", uses, "write");
  assertExamples("saga", examples);

  return Object.freeze({
    kind: "saga" as const,
    on,
    state,
    steps: Object.freeze([...steps]),
    uses: Object.freeze({ ...uses }),
    errors: Object.freeze(Object.assign({}, ...steps.map(({ errors }) => errors))),
    hasOnFailed: onFailed !== undefined,
    examples: Object.freeze([...examples]),
    initialState: config.initialState,
    onFailed: onFailed ?? (() => undefined),
  }) as unknown as SagaDefinition;
}
