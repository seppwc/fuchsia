import { describe, expect, it } from "vitest";
import { defineRoles, matchesAccess, type RoleSet } from "./roles";

describe("defineRoles()", () => {
  it("exposes frozen role names and creates frozen RoleSets", () => {
    const roles = defineRoles("customer", "staff", "admin");
    const staffOrAdmin = roles.any("staff", "admin");

    expect(roles.names).toEqual(["customer", "staff", "admin"]);
    expect(Object.isFrozen(roles)).toBe(true);
    expect(Object.isFrozen(roles.names)).toBe(true);
    expect(Object.isFrozen(staffOrAdmin)).toBe(true);
    expect(staffOrAdmin.roles).toEqual(["staff", "admin"]);
  });

  it.each([
    { label: "no roles", args: [] as string[] },
    { label: "empty role name", args: ["customer", ""] },
    { label: "reserved public role name", args: ["customer", "public"] },
    { label: "duplicate role names", args: ["staff", "staff"] },
  ])("throws on invalid role definition: $label", ({ args }) => {
    expect(() => defineRoles(...args)).toThrow();
  });

  describe("matchesAccess()", () => {
    const roles = defineRoles("customer", "staff", "admin");

    it.each([
      {
        label: "public allows null actor",
        access: "public" as const,
        actor: null,
        expected: true,
      },
      {
        label: "public allows authenticated actor",
        access: "public" as const,
        actor: { role: "customer" },
        expected: true,
      },
      {
        label: "roles.any matches listed role",
        access: roles.any("staff", "admin"),
        actor: { role: "staff" },
        expected: true,
      },
      {
        label: "roles.any matches second listed role",
        access: roles.any("staff", "admin"),
        actor: { role: "admin" },
        expected: true,
      },
      {
        label: "roles.any rejects unlisted role",
        access: roles.any("staff", "admin"),
        actor: { role: "customer" },
        expected: false,
      },
      {
        label: "roles.any rejects null actor",
        access: roles.any("customer"),
        actor: null,
        expected: false,
      },
      {
        label: "no hidden hierarchy: staff does not grant admin",
        access: roles.any("admin"),
        actor: { role: "staff" },
        expected: false,
      },
      {
        label: "no hidden hierarchy: admin does not grant staff",
        access: roles.any("staff"),
        actor: { role: "admin" },
        expected: false,
      },
    ])("matches role sets without hidden hierarchy: $label", ({ access, actor, expected }) => {
      const allowed = matchesAccess(access as "public" | RoleSet<string>, actor);

      expect(allowed).toBe(expected);
    });
  });
});
