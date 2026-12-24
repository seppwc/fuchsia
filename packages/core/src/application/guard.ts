import { isSchema, type Infer, type Schema } from "../schema/t";
import {
  isPort,
  type InferPortMethods,
  type Port,
  type PortKind,
  type ReadPort,
} from "./ports";
import { isRoleSet, type Actor, type PublicAccess, type RoleSet } from "./roles";

const GUARD_DENY = Symbol("fuchsia.guard.deny");

export type GuardDenyReason = "notFound" | "forbidden" | "unauthenticated";

export interface GuardDeny<R extends GuardDenyReason = GuardDenyReason> {
  readonly [GUARD_DENY]: true;
  readonly reason: R;
}

export interface GuardDenyFn {
  notFound(): GuardDeny<"notFound">;
  forbidden(): GuardDeny<"forbidden">;
  unauthenticated(): GuardDeny<"unauthenticated">;
}

export const guardDeny: GuardDenyFn = Object.freeze({
  notFound(): GuardDeny<"notFound"> {
    return Object.freeze({ [GUARD_DENY]: true as const, reason: "notFound" as const });
  },
  forbidden(): GuardDeny<"forbidden"> {
    return Object.freeze({ [GUARD_DENY]: true as const, reason: "forbidden" as const });
  },
  unauthenticated(): GuardDeny<"unauthenticated"> {
    return Object.freeze({
      [GUARD_DENY]: true as const,
      reason: "unauthenticated" as const,
    });
  },
});

export function isGuardDeny(value: unknown): value is GuardDeny {
  return (
    typeof value === "object" &&
    value !== null &&
    GUARD_DENY in value &&
    (value as { [GUARD_DENY]?: unknown })[GUARD_DENY] === true
  );
}

export type GuardRoles = PublicAccess | RoleSet<string>;

export type GuardActorOf<TRoles extends GuardRoles> =
  TRoles extends PublicAccess ? Actor | null : Actor;

export type GuardBoundUses<TUses> = {
  readonly [K in keyof TUses]: InferPortMethods<TUses[K]>;
};

export type GuardUsesConstraint<TUses> = {
  readonly [K in keyof TUses]: ReadPort<InferPortMethods<TUses[K]>>;
};

export interface GuardCheckContext<
  TRoles extends GuardRoles,
  TInput,
  TUses extends Record<string, unknown>,
> {
  readonly actor: GuardActorOf<TRoles>;
  readonly input: TInput;
  readonly uses: TUses;
  readonly deny: GuardDenyFn;
}

export interface GuardConfig<
  TRoles extends GuardRoles,
  TInputSchema extends Schema<unknown>,
  TUses,
  TCheckResult,
> {
  readonly roles: TRoles;
  readonly input: TInputSchema;
  readonly uses: TUses;
  check(
    ctx: GuardCheckContext<TRoles, Infer<TInputSchema>, GuardBoundUses<TUses>>,
  ): Promise<TCheckResult> | TCheckResult;
}

export interface GuardDefinition<
  TRoles extends GuardRoles = GuardRoles,
  TInput = unknown,
  TSubject = unknown,
  TUses = Record<string, Port<unknown, PortKind>>,
> {
  readonly kind: "guard";
  readonly roles: TRoles;
  readonly input: Schema<TInput>;
  readonly uses: Readonly<TUses>;
  readonly __subject?: TSubject;
  check(
    ctx: GuardCheckContext<TRoles, TInput, GuardBoundUses<TUses>>,
  ): Promise<TSubject | GuardDeny> | TSubject | GuardDeny;
}

export function isGuard(value: unknown): value is GuardDefinition {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    (value as { kind: unknown }).kind === "guard" &&
    "check" in value &&
    typeof (value as { check: unknown }).check === "function"
  );
}

export function guard<
  TRoles extends GuardRoles,
  TInputSchema extends Schema<unknown>,
  TUses extends GuardUsesConstraint<TUses>,
  TCheckResult,
>(
  config: GuardConfig<TRoles, TInputSchema, TUses, TCheckResult>,
): GuardDefinition<
  TRoles,
  Infer<TInputSchema>,
  Exclude<Awaited<TCheckResult>, GuardDeny>,
  TUses
> {
  if (config.roles !== "public" && !isRoleSet(config.roles)) {
    throw new Error('guard() requires roles to be "public" or a RoleSet.');
  }
  if (!isSchema(config.input)) {
    throw new Error("guard() requires a valid input schema.");
  }
  if (typeof config.uses !== "object" || config.uses === null) {
    throw new Error("guard() requires a uses object.");
  }
  for (const [useName, portValue] of Object.entries(config.uses)) {
    if (!isPort(portValue)) {
      throw new Error(`guard() uses.${useName} must be a readPort.`);
    }
    if (portValue.kind !== "read") {
      throw new Error(
        `guard() uses.${useName} must be a readPort (write ports are forbidden).`,
      );
    }
  }
  if (typeof config.check !== "function") {
    throw new Error("guard() requires a check function.");
  }

  return Object.freeze({
    kind: "guard",
    roles: config.roles,
    input: config.input as Schema<Infer<TInputSchema>>,
    uses: Object.freeze({ ...config.uses }),
    check: config.check as GuardDefinition<
      TRoles,
      Infer<TInputSchema>,
      Exclude<Awaited<TCheckResult>, GuardDeny>,
      TUses
    >["check"],
  });
}
