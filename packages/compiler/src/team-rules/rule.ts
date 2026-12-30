import { join, sep } from "node:path";
import type ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import { createDiagnostic } from "../rules/ast-helpers";
import { createCodeFinder, type CodeFinder } from "./code-finder";
import { isTeamRuleName, type TeamRuleName } from "./rule-name";

/** The folder in the root of a project that has its own rules. */
export const RULES_FOLDER = "rules";

export interface RuleProblem {
  /** What is wrong. */
  readonly message: string;
  /** What to do instead. */
  readonly fix: string;
}

export interface TeamRuleContext extends RuleContext, CodeFinder {
  /** Reports a problem at `node`, or at the start of a file for a `ts.SourceFile`. */
  report(node: ts.Node, problem: RuleProblem): void;
}

export interface TeamRuleConfig {
  /** The reason for the rule. `fuchsia check` prints it with every problem. */
  readonly why: string;
  readonly check: (ctx: TeamRuleContext) => void;
}

/** A rule of a team. It is a `CheckRule`, so `extraRules` of `checkProject()` takes it too. */
export interface TeamRule extends CheckRule {
  readonly kind: "rule";
  readonly ruleName: TeamRuleName;
  readonly why: string;
}

/** Looks at the value, and not at a class, because a package can have its own copy of this one. */
export function isTeamRule(value: unknown): value is TeamRule {
  return typeof value === "function" && "kind" in value && value.kind === "rule";
}

function assertText(value: unknown, owner: string, field: string): void {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${owner} needs a "${field}".`);
  }
}

function runCheck(name: string, { why, check }: TeamRuleConfig, ctx: RuleContext): Diagnostic[] {
  const rulesDir = join(ctx.projectRoot, RULES_FOLDER) + sep;
  const checkedContext: RuleContext = {
    ...ctx,
    // Rules and their tests contain the code that they look for.
    sourceFiles: ctx.sourceFiles.filter(({ fileName }) => !join(fileName).startsWith(rulesDir)),
  };
  const diagnostics: Diagnostic[] = [];
  const result: unknown = check({
    ...checkedContext,
    ...createCodeFinder(checkedContext),
    report(node, { message, fix }) {
      assertText(message, "report()", "message");
      assertText(fix, "report()", "fix");
      diagnostics.push({ ...createDiagnostic(node.getSourceFile(), node, name, message, fix), why });
    },
  });
  if (result instanceof Promise) {
    throw new Error("check() must not be async, because its problems would be reported too late.");
  }
  return diagnostics;
}

/**
 * Defines a rule of your team. `fuchsia check` runs those in `rules/<name>.rule.ts`, and those of
 * the packages in `extends` of `fuchsia.config.json`.
 */
export function rule(name: TeamRuleName, config: TeamRuleConfig): TeamRule {
  if (!isTeamRuleName(name)) {
    throw new Error(
      `Invalid rule name "${name}". Expected <team>/<name> in kebab-case, such as "acme/no-default-port".`,
    );
  }
  assertText(config.why, `Rule "${name}"`, "why");
  if (typeof config.check !== "function") {
    throw new Error(`Rule "${name}" needs a "check" function.`);
  }

  const checkRule: CheckRule = (ctx) => {
    try {
      return runCheck(name, config, ctx);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Rule "${name}" failed: ${reason}`, { cause: error });
    }
  };
  return Object.assign(checkRule, { kind: "rule", ruleName: name, why: config.why } as const);
}
