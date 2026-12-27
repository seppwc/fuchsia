import {
  EXIT_FAILURE,
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CommandArguments } from "../../command-line/command-arguments";
import { divertStdout } from "./divert-stdout";
import { ProjectChecker, type ProjectCheckResult } from "./project-checker";

const JSON_SWITCH = "--json";
const JSON_INDENT = 2;

export class CheckCommand implements CliCommand {
  readonly names = ["check"];
  readonly usage = [`check [${JSON_SWITCH}]`];
  readonly options = [];
  readonly switches = [JSON_SWITCH];

  async run(
    args: CommandArguments,
    { projectRoot, stdout, stderr }: CommandContext,
  ): Promise<number> {
    const checker = new ProjectChecker(projectRoot);
    if (args.hasSwitch(JSON_SWITCH)) {
      const result = await divertStdout(() => checker.check());
      stdout.write(`${JSON.stringify(result, null, JSON_INDENT)}\n`);
      return result.ok ? EXIT_SUCCESS : EXIT_FAILURE;
    }

    const result = await checker.check();
    stderr.write(this.renderProblems(result));
    if (!result.ok) {
      return EXIT_FAILURE;
    }
    const { passed, total } = result.examples;
    stdout.write(`Check passed: ${passed}/${total} examples passed\n`);
    return EXIT_SUCCESS;
  }

  private renderProblems({
    diagnostics,
    examples,
    skippedPages,
  }: ProjectCheckResult): string {
    return [
      ...diagnostics.map(({ file, line, column, rule, message, fix }) => {
        const location = line ? `:${line}:${column ?? 1}` : "";
        return `${file}${location} [${rule}] ${message}\n  fix: ${fix}\n`;
      }),
      ...examples.failures.map(
        ({ operationName, exampleName, message }) =>
          `${operationName} (${exampleName}): ${message}\n`,
      ),
      ...examples.uncoveredErrors.map(
        ({ operationName, error }) =>
          `warning: no example on "${operationName}" expects its declared error "${error}"\n`,
      ),
      ...skippedPages.map(
        (pageName) =>
          `warning: skipped the examples of "${pageName}"; run view pages with runExamples() and your renderer\n`,
      ),
    ].join("");
  }
}
