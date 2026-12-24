import type { DomainEvent, EventDefinition } from "../domain/event";
import type { BoundUses, CommandUsesConstraint } from "./operation";
import { isPort, type Port, type PortKind } from "./ports";

export interface PolicyRunContext<
  TEventName extends string = string,
  TPayload = unknown,
  TUses = Record<string, Port<unknown, PortKind>>,
> {
  readonly event: DomainEvent<TEventName, Readonly<TPayload>>;
  readonly uses: BoundUses<TUses>;
}

export interface PolicyConfig<
  TEventName extends string,
  TPayload,
  TUses extends Record<string, Port<unknown, PortKind>> = Record<never, never>,
> {
  readonly on: EventDefinition<TEventName, TPayload>;
  readonly uses?: TUses & CommandUsesConstraint<TUses>;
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

export function policy<
  TEventName extends string,
  TPayload,
  TUses extends Record<string, Port<unknown, PortKind>> = Record<never, never>,
>(
  config: PolicyConfig<TEventName, TPayload, TUses>,
): PolicyDefinition<TEventName, TPayload, TUses> {
  if (!isEventDefinition(config.on)) {
    throw new Error("Policy requires a valid event() definition for `on`.");
  }
  if (typeof config.run !== "function") {
    throw new Error(`Policy on "${config.on.name}" requires a run() function.`);
  }

  const uses = (config.uses ?? {}) as TUses;
  for (const [key, portDef] of Object.entries(uses)) {
    if (!isPort(portDef)) {
      throw new Error(`Policy on "${config.on.name}" uses.${key} must be a port.`);
    }
  }

  return Object.freeze({
    kind: "policy" as const,
    on: config.on,
    uses: Object.freeze({ ...uses }),
    run: config.run,
  });
}
