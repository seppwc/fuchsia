import type { CheckedDiagnostic, CheckProjectOptions } from "@fuchsiajs/compiler";
import {
  EXIT_FAILURE,
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CommandArguments } from "../../command-line/command-arguments";
import { printJson } from "../../command-line/json-output";
import { ProjectChecker, type ProjectCheckResult } from "./project-checker";

const JSON_SWITCH = "--json";

function renderDiagnostic({
  file,
  line,
  column,
  rule,
  message,
  why,
  fix,
  severity,
  failsFrom,
}: CheckedDiagnostic): string {
  const location = line ? `:${line}:${column ?? 1}` : "";
  return [
    `${severity === "warning" ? "warning: " : ""}${file}${location} [${rule}] ${message}\n`,
    ...(why === undefined ? [] : [`  why: ${why}\n`]),
    `  fix: ${fix}\n`,
    ...(failsFrom === undefined ? [] : [`  This will fail from version ${failsFrom}.\n`]),
  ].join("");
}

export class CheckCommand implements CliCommand {
  readonly names = ["check"];
  readonly usage = [`check [${JSON_SWITCH}]`];
  readonly options = [];
  readonly switches = [JSON_SWITCH];

  constructor(private readonly checkOptions: CheckProjectOptions = {}) {}

  async run(
    args: CommandArguments,
    { projectRoot, stdout, stderr }: CommandContext,
  ): Promise<number> {
    const checker = new ProjectChecker(projectRoot, this.checkOptions);
    if (args.hasSwitch(JSON_SWITCH)) {
      const { ok } = await printJson(stdout, () => checker.check());
      return ok ? EXIT_SUCCESS : EXIT_FAILURE;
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
    disabledRules,
  }: ProjectCheckResult): string {
    return [
      ...diagnostics.map(renderDiagnostic),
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
      ...disabledRules.map((rule) => `note: "${rule}" is off in fuchsia.config.json\n`),
    ].join("");
  }
}
