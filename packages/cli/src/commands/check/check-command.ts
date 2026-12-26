import { runCheckCommand, type CheckCommandResult } from "./check";
import {
  EXIT_FAILURE,
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";

function renderProblems({
  diagnostics,
  examples,
  skippedPages,
}: CheckCommandResult): string[] {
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
  ];
}

export class CheckCommand implements CliCommand {
  readonly names = ["check"];
  readonly usage = ["check"];

  async run(
    _args: readonly string[],
    { projectRoot, stdout, stderr }: CommandContext,
  ): Promise<number> {
    const result = await runCheckCommand(projectRoot);
    for (const problem of renderProblems(result)) {
      stderr.write(problem);
    }
    if (!result.ok) {
      return EXIT_FAILURE;
    }
    const { passed, total } = result.examples;
    stdout.write(`Check passed: ${passed}/${total} examples passed\n`);
    return EXIT_SUCCESS;
  }
}
