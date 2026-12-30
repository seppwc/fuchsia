import { join, sep } from "node:path";
import type { RuleContext, RuleProblem, TeamRule, TeamRuleProblem } from "fuchsiajs/rules";
import { createDiagnostic } from "../rules/ast-helpers";
import { createCodeFinder } from "./code-finder";

/** The folder in the root of a project that has its own rules. */
export const RULES_FOLDER = "rules";

function assertComplete(problem: RuleProblem): void {
  for (const field of ["message", "fix"] as const) {
    if (typeof problem[field] !== "string" || problem[field].trim() === "") {
      throw new Error(`report() needs a "${field}".`);
    }
  }
}

function runCheck({ name, why, check }: TeamRule, ctx: RuleContext): TeamRuleProblem[] {
  const rulesDir = join(ctx.projectRoot, RULES_FOLDER) + sep;
  const checkedContext: RuleContext = {
    ...ctx,
    // Rules and their tests contain the code that they look for.
    sourceFiles: ctx.sourceFiles.filter(({ fileName }) => !join(fileName).startsWith(rulesDir)),
  };
  const problems: TeamRuleProblem[] = [];
  const result: unknown = check({
    ...checkedContext,
    ...createCodeFinder(checkedContext),
    report(node, problem) {
      assertComplete(problem);
      const { message, fix } = problem;
      problems.push({ ...createDiagnostic(node.getSourceFile(), node, name, message, fix), why });
    },
  });
  if (result instanceof Promise) {
    throw new Error("check() must not be async, because its problems would be reported too late.");
  }
  return problems;
}

export function runTeamRule(rule: TeamRule, ctx: RuleContext): TeamRuleProblem[] {
  try {
    return runCheck(rule, ctx);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Rule "${rule.name}" failed: ${reason}`, { cause: error });
  }
}
