export type PublicAccess = "public";

export interface RoleSet<Role extends string = string> {
  readonly kind: "roles";
  readonly roles: readonly Role[];
  includes(role: string): boolean;
}

export interface RolesDefinition<Role extends string = string> {
  readonly names: readonly Role[];
  any(...selected: Role[]): RoleSet<Role>;
}

export interface ActorLike {
  readonly role: string;
}

export interface Actor extends ActorLike {
  readonly id: string;
  readonly role: string;
}

/** Declares the application's roles. Grant them with `access: roles.any(...)`. */
export function defineRoles<const R extends readonly string[]>(
  ...roleNames: R
): RolesDefinition<R[number]> {
  if (roleNames.length === 0) {
    throw new Error("defineRoles() requires at least one role name.");
  }

  const seen = new Set<string>();
  for (const name of roleNames) {
    if (name.trim().length === 0) {
      throw new Error("Role names must be non-empty strings.");
    }
    if (name === "public") {
      throw new Error('Role name "public" is reserved for public access.');
    }
    if (seen.has(name)) {
      throw new Error(`Duplicate role name "${name}".`);
    }
    seen.add(name);
  }

  const frozenNames = Object.freeze([...roleNames]) as readonly R[number][];

  return Object.freeze({
    names: frozenNames,
    any(...selected: R[number][]): RoleSet<R[number]> {
      const allowed = new Set<string>(selected);
      const frozenSelected = Object.freeze([...selected]) as readonly R[number][];

      return Object.freeze({
        kind: "roles",
        roles: frozenSelected,
        includes(role: string): boolean {
          return allowed.has(role);
        },
      });
    },
  });
}

export function isRoleSet(value: unknown): value is RoleSet<string> {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    (value as { kind: unknown }).kind === "roles" &&
    "includes" in value &&
    typeof (value as { includes: unknown }).includes === "function"
  );
}

export function matchesAccess(
  access: PublicAccess | RoleSet<string>,
  actor: ActorLike | null | undefined,
): boolean {
  if (access === "public") {
    return true;
  }
  if (!actor) {
    return false;
  }
  return access.includes(actor.role);
}
