import { createRequire } from "node:module";
import { join } from "node:path";
import type { RuleProblem } from "./rule-context";
import type { TeamRule } from "./rule";

const COMPILER = "@fuchsiajs/compiler";

/** What a rule reported, and where. */
export interface TeamRuleProblem extends RuleProblem {
  readonly file: string;
  /** Starts at 1, as `column` does. */
  readonly line?: number;
  readonly column?: number;
  readonly rule: string;
  readonly why: string;
}

/** Takes the code of each file by its path in a project. */
export type RuleTester = (
  rule: TeamRule,
  files: Readonly<Record<string, string>>,
) => readonly TeamRuleProblem[];

/** Uses the compiler of the project, because this package cannot depend on it. */
function loadRuleTester(): RuleTester {
  try {
    const requireFromProject = createRequire(join(process.cwd(), "package.json"));
    return (requireFromProject(COMPILER) as { readonly testRule: RuleTester }).testRule;
  } catch (error) {
    throw new Error(
      `testRule() could not load "${COMPILER}". Add it to the devDependencies of your project, and run the test there.`,
      { cause: error },
    );
  }
}

/**
 * Runs a rule on a few files, given by their path in a project, such as
 * `src/contexts/ordering/events.ts`. Returns what it reports, with the same paths. Nothing is
 * written, and the files are not type-checked. Needs `@fuchsiajs/compiler`.
 */
export const testRule: RuleTester = (rule, files) => loadRuleTester()(rule, files);
