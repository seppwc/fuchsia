import type { DomainEvent, EventDefinition } from "../../domain/events/event";
import type { PlainData } from "../../schema/t";
import type { SavedState } from "../operations/operation";
import type { BoundUses, CommandUsesConstraint } from "../ports/uses";
import { assertExamples, assertHandler, assertUses } from "../definition-checks";
import type { ExampleGiven } from "../examples";
import type { InferPortMethods, Port, PortKind } from "../ports/ports";
import type { RepositoryPort } from "../ports/repository";

export interface SubscriberRunContext<
  TEventName extends string = string,
  TPayload = unknown,
  TUses = Record<string, Port<unknown, PortKind>>,
> {
  readonly event: DomainEvent<TEventName, Readonly<TPayload>>;
  /**
   * Unique for this event and this subscriber, and the same when it is retried. Pass
   * it to services that can ignore a request they have already handled.
   */
  readonly idempotencyKey: string;
  readonly uses: BoundUses<TUses>;
}

type RecordableCalls<TUse> = TUse extends { readonly kind: "read" } | Pick<RepositoryPort<unknown>, "aggregate">
  ? never
  : {
      readonly [Method in keyof InferPortMethods<TUse>]?: InferPortMethods<TUse>[Method] extends (
        ...args: infer Args
      ) => unknown
        ? readonly Readonly<Args>[]
        : never;
    };

export interface SubscriberExampleExpect<TUses> {
  /**
   * The aggregate state the subscriber saved, or `null` if it saved nothing.
   * Required when `uses` has a repository that can save.
   */
  readonly saved?: SavedState<TUses> | null;
  /** Every event of the saved aggregate, in order. Defaults to none. */
  readonly events?: readonly DomainEvent[];
  /** The arguments of each call of a write port, in order. Defaults to none. */
  readonly calls?: { readonly [K in keyof TUses]?: RecordableCalls<TUses[K]> };
}

export interface SubscriberExample<TPayload, TUses> {
  readonly name: string;
  /** The payload of the event. */
  readonly event: PlainData<TPayload>;
  /** Port stubs. A method of a write port that is in `expect.calls` needs none. */
  readonly given?: ExampleGiven<TUses, "public">;
  readonly expect: SubscriberExampleExpect<TUses>;
}

/** An example whose types were already checked by `subscriber()`. */
export interface RunnableSubscriberExample {
  readonly name: string;
  readonly event: unknown;
  readonly given?: Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>;
  readonly expect: {
    readonly saved?: unknown;
    readonly events?: readonly DomainEvent[];
    readonly calls?: Readonly<
      Record<string, Readonly<Record<string, readonly unknown[] | undefined>> | undefined>
    >;
  };
}

export interface SubscriberConfig<
  TEventName extends string,
  TPayload,
  TUses extends Record<string, Port<unknown, PortKind>>,
> {
  readonly on: EventDefinition<TEventName, TPayload>;
  readonly uses: TUses & CommandUsesConstraint<TUses>;
  readonly run: (ctx: SubscriberRunContext<TEventName, TPayload, TUses>) => Promise<void> | void;
  readonly examples?: readonly SubscriberExample<TPayload, TUses>[];
}

export interface SubscriberDefinition<
  TEventName extends string = string,
  TPayload = unknown,
  TUses extends Record<string, Port<unknown, PortKind>> = Record<string, Port<unknown, PortKind>>,
> {
  readonly kind: "subscriber";
  readonly on: EventDefinition<TEventName, TPayload>;
  readonly uses: Readonly<TUses>;
  run(ctx: SubscriberRunContext<TEventName, TPayload, TUses>): Promise<void> | void;
  readonly examples: readonly RunnableSubscriberExample[];
}

function isEventDefinition(value: unknown): value is EventDefinition<string, unknown> {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.name === "string" &&
    candidate.name.length > 0 &&
    typeof candidate.create === "function" &&
    typeof candidate.parse === "function"
  );
}

export function isSubscriber(value: unknown): value is SubscriberDefinition {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    candidate.kind === "subscriber" &&
    typeof candidate.run === "function" &&
    isEventDefinition(candidate.on)
  );
}

/**
 * Reacts to an event after the command that caused it has committed. Subscribers
 * are the only way for one context to respond to another.
 */
export function subscriber<
  TEventName extends string,
  TPayload,
  TUses extends Record<string, Port<unknown, PortKind>>,
>(
  config: SubscriberConfig<TEventName, TPayload, TUses>,
): SubscriberDefinition<TEventName, TPayload, TUses> {
  if (!isEventDefinition(config.on)) {
    throw new Error("subscriber() requires a valid event() definition for `on`.");
  }
  assertHandler("subscriber", "run", config.run);
  assertUses("subscriber", config.uses, "write");
  if (config.examples !== undefined) {
    assertExamples("subscriber", config.examples);
  }

  return Object.freeze({
    kind: "subscriber" as const,
    on: config.on,
    uses: Object.freeze({ ...(config.uses as TUses) }),
    run: config.run,
    examples: Object.freeze([...((config.examples ?? []) as readonly RunnableSubscriberExample[])]),
  });
}
