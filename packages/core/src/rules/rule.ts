import type { TeamRuleContext } from "./rule-context";
import { isTeamRuleName, type TeamRuleName } from "./rule-name";

export interface TeamRuleConfig {
  /** The reason for the rule. `fuchsia check` prints it with every problem. */
  readonly why: string;
  readonly check: (ctx: TeamRuleContext) => void;
}

/** A rule of a team, which `rule()` defines and `fuchsia check` runs. */
export interface TeamRule extends TeamRuleConfig {
  readonly kind: "rule";
  readonly name: TeamRuleName;
}

/** Looks at the value, and not at a class, because a package can have its own copy of this one. */
export function isTeamRule(value: unknown): value is TeamRule {
  return typeof value === "object" && value !== null && "kind" in value && value.kind === "rule";
}

/**
 * Defines a rule of your team. `fuchsia check` runs those in `rules/<name>/<name>.rule.ts`, and those of
 * the packages in `extends` of `fuchsia.config.json`.
 */
export function rule(name: TeamRuleName, { why, check }: TeamRuleConfig): TeamRule {
  if (!isTeamRuleName(name)) {
    throw new Error(
      `Invalid rule name "${name}". Expected <team>/<name> in kebab-case, such as "acme/no-default-port".`,
    );
  }
  if (typeof why !== "string" || why.trim() === "") {
    throw new Error(`Rule "${name}" needs a "why".`);
  }
  if (typeof check !== "function") {
    throw new Error(`Rule "${name}" needs a "check" function.`);
  }
  return Object.freeze({ kind: "rule", name, why, check });
}
