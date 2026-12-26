import { isSchema, type Infer, type Schema } from "../../schema/t";
import { assertUses } from "../definition-checks";
import {
  type InferPortMethods,
  type Port,
  type PortKind,
  type ReadPort,
} from "../ports/ports";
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

export type GuardAccess = PublicAccess | RoleSet<string>;

export function assertRoleAccess(owner: string, access: unknown): void {
  if (access !== "public" && !isRoleSet(access)) {
    throw new Error(`${owner} requires access to be "public" or a RoleSet.`);
  }
}

export type GuardActorOf<TAccess extends GuardAccess> =
  TAccess extends PublicAccess ? Actor | null : Actor;

export type GuardBoundUses<TUses> = {
  readonly [K in keyof TUses]: InferPortMethods<TUses[K]>;
};

export type GuardUsesConstraint<TUses> = {
  readonly [K in keyof TUses]: ReadPort<InferPortMethods<TUses[K]>>;
};

export interface GuardCheckContext<
  TAccess extends GuardAccess,
  TInput,
  TUses extends Record<string, unknown>,
> {
  readonly actor: GuardActorOf<TAccess>;
  readonly input: TInput;
  readonly uses: TUses;
  readonly deny: GuardDenyFn;
}

export interface GuardConfig<
  TAccess extends GuardAccess,
  TInputSchema extends Schema<unknown>,
  TUses,
  TCheckResult,
> {
  readonly access: TAccess;
  readonly input: TInputSchema;
  readonly uses: TUses;
  check(
    ctx: GuardCheckContext<TAccess, Infer<TInputSchema>, GuardBoundUses<TUses>>,
  ): Promise<TCheckResult> | TCheckResult;
}

export interface GuardDefinition<
  TAccess extends GuardAccess = GuardAccess,
  TInput = unknown,
  TResource = unknown,
  TUses = Record<string, Port<unknown, PortKind>>,
> {
  readonly kind: "guard";
  readonly access: TAccess;
  readonly input: Schema<TInput>;
  readonly uses: Readonly<TUses>;
  readonly __resource?: TResource;
  check(
    ctx: GuardCheckContext<TAccess, TInput, GuardBoundUses<TUses>>,
  ): Promise<TResource | GuardDeny> | TResource | GuardDeny;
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

/**
 * Decides access from data, such as ownership. Return the loaded resource to
 * allow the call, or `deny.<reason>()`. The operation receives the resource.
 */
export function guard<
  TAccess extends GuardAccess,
  TInputSchema extends Schema<unknown>,
  TUses extends GuardUsesConstraint<TUses>,
  TCheckResult,
>(
  config: GuardConfig<TAccess, TInputSchema, TUses, TCheckResult>,
): GuardDefinition<
  TAccess,
  Infer<TInputSchema>,
  Exclude<Awaited<TCheckResult>, GuardDeny>,
  TUses
> {
  assertRoleAccess("guard()", config.access);
  if (!isSchema(config.input)) {
    throw new Error("guard() requires a valid input schema.");
  }
  assertUses("guard", config.uses, "read");
  if (typeof config.check !== "function") {
    throw new Error("guard() requires a check function.");
  }

  return Object.freeze({
    kind: "guard",
    access: config.access,
    input: config.input as Schema<Infer<TInputSchema>>,
    uses: Object.freeze({ ...config.uses }),
    check: config.check as GuardDefinition<
      TAccess,
      Infer<TInputSchema>,
      Exclude<Awaited<TCheckResult>, GuardDeny>,
      TUses
    >["check"],
  });
}
