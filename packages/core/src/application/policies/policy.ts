import type { DomainEvent, EventDefinition } from "../../domain/events/event";
import type { BoundUses, CommandUsesConstraint } from "../ports/uses";
import { assertHandler, assertUses } from "../definition-checks";
import type { Port, PortKind } from "../ports/ports";

export interface PolicyRunContext<
  TEventName extends string = string,
  TPayload = unknown,
  TUses = Record<string, Port<unknown, PortKind>>,
> {
  readonly event: DomainEvent<TEventName, Readonly<TPayload>>;
  /**
   * Unique for this event and this policy, and the same when it is retried. Pass
   * it to services that can ignore a request they have already handled.
   */
  readonly idempotencyKey: string;
  readonly uses: BoundUses<TUses>;
}

export interface PolicyConfig<
  TEventName extends string,
  TPayload,
  TUses extends Record<string, Port<unknown, PortKind>>,
> {
  readonly on: EventDefinition<TEventName, TPayload>;
  readonly uses: TUses & CommandUsesConstraint<TUses>;
  readonly run: (ctx: PolicyRunContext<TEventName, TPayload, TUses>) => Promise<void> | void;
}

export interface PolicyDefinition<
  TEventName extends string = string,
  TPayload = unknown,
  TUses extends Record<string, Port<unknown, PortKind>> = Record<string, Port<unknown, PortKind>>,
> {
  readonly kind: "policy";
  readonly on: EventDefinition<TEventName, TPayload>;
  readonly uses: Readonly<TUses>;
  run(ctx: PolicyRunContext<TEventName, TPayload, TUses>): Promise<void> | void;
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

export function isPolicy(value: unknown): value is PolicyDefinition {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    candidate.kind === "policy" &&
    typeof candidate.run === "function" &&
    isEventDefinition(candidate.on)
  );
}

/**
 * Reacts to an event after the command that caused it has committed. Policies
 * are the only way for one context to respond to another.
 */
export function policy<
  TEventName extends string,
  TPayload,
  TUses extends Record<string, Port<unknown, PortKind>>,
>(
  config: PolicyConfig<TEventName, TPayload, TUses>,
): PolicyDefinition<TEventName, TPayload, TUses> {
  if (!isEventDefinition(config.on)) {
    throw new Error("policy() requires a valid event() definition for `on`.");
  }
  assertHandler("policy", "run", config.run);
  assertUses("policy", config.uses, "write");

  return Object.freeze({
    kind: "policy" as const,
    on: config.on,
    uses: Object.freeze({ ...(config.uses as TUses) }),
    run: config.run,
  });
}
