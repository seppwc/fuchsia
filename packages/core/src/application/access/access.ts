import type { Port, PortKind } from "../ports/ports";
import { isGuard, type GuardAccess, type GuardDefinition } from "./guard";
import { isRoleSet, matchesAccess, type Actor, type PublicAccess, type RoleSet } from "./roles";

/** For queries that only other contexts call, through a `contract()`. They have no URL. */
export type InternalAccess = "internal";

/** Who may call something over HTTP. */
export type CallerAccess<
  TGuardInput = unknown,
  TResource = unknown,
  TGuardUses = Record<string, Port<unknown, PortKind>>,
  TRoles extends GuardAccess = GuardAccess,
> =
  | PublicAccess
  | RoleSet<string>
  | GuardDefinition<TRoles, TGuardInput, TResource, TGuardUses>;

export type OperationAccess<
  TGuardInput = unknown,
  TResource = unknown,
  TGuardUses = Record<string, Port<unknown, PortKind>>,
  TRoles extends GuardAccess = GuardAccess,
> = CallerAccess<TGuardInput, TResource, TGuardUses, TRoles> | InternalAccess;

export type GuardInputOf<TAccess> =
  TAccess extends GuardDefinition<GuardAccess, infer TGuardInput, unknown, Record<string, Port<unknown, PortKind>>>
    ? TGuardInput
    : unknown;

export type GuardUsesOf<TAccess> =
  TAccess extends GuardDefinition<GuardAccess, unknown, unknown, infer TGuardUses>
    ? TGuardUses
    : Record<never, never>;

export type ResourceOf<TAccess> =
  TAccess extends GuardDefinition<GuardAccess, unknown, infer TResource, Record<string, Port<unknown, PortKind>>>
    ? TResource
    : undefined;

export type ActorOf<TAccess> =
  TAccess extends InternalAccess
    ? null
    : TAccess extends PublicAccess
    ? Actor | null
    : TAccess extends GuardDefinition<infer TRoles, unknown, unknown, Record<string, Port<unknown, PortKind>>>
      ? TRoles extends PublicAccess
        ? Actor | null
        : Actor
      : Actor;

export type AccessEvaluationResult =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: "unauthenticated" | "forbidden" };

export function evaluateOperationAccess(
  access: CallerAccess,
  actor: Actor | null | undefined,
): AccessEvaluationResult {
  if (access === "public") {
    return { allowed: true };
  }
  const requiredRoles = isGuard(access) ? access.access : access;
  if (requiredRoles === "public") {
    return { allowed: true };
  }
  if (!actor) {
    return { allowed: false, reason: "unauthenticated" };
  }
  if (!matchesAccess(requiredRoles, actor)) {
    return { allowed: false, reason: "forbidden" };
  }
  return { allowed: true };
}

export function assertAccess(owner: string, access: unknown): void {
  if (access !== "public" && !isRoleSet(access) && !isGuard(access)) {
    throw new Error(`${owner}() requires access to be "public", a RoleSet, or a guard.`);
  }
}
