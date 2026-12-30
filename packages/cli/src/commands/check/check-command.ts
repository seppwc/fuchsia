import type { CheckProjectOptions } from "@fuchsiajs/compiler";
import {
  EXIT_FAILURE,
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CliProcess } from "../../command-line/cli-process";
import type { CommandArguments } from "../../command-line/command-arguments";
import { printJson } from "../../command-line/json-output";
import { waitForStopSignal } from "../../command-line/stop-signal";
import { ProjectChecker, type ProjectCheckResult } from "./project-checker";
import { renderDiagnostic } from "./render-diagnostic";
import { WatchedCheck } from "./watch/watched-check";

const JSON_SWITCH = "--json";
const WATCH_SWITCH = "--watch";
const NO_EXAMPLES_SWITCH = "--no-examples";

export class CheckCommand implements CliCommand {
  readonly names = ["check"];
  readonly usage = [`check [${JSON_SWITCH} | ${WATCH_SWITCH}] [${NO_EXAMPLES_SWITCH}]`];
  readonly options = [];
  readonly switches = [JSON_SWITCH, WATCH_SWITCH, NO_EXAMPLES_SWITCH];

  constructor(
    private readonly cliProcess: CliProcess,
    private readonly checkOptions: CheckProjectOptions = {},
  ) {}

  async run(
    args: CommandArguments,
    context: CommandContext,
  ): Promise<number> {
    const runExamples = !args.hasSwitch(NO_EXAMPLES_SWITCH);
    if (args.hasSwitch(WATCH_SWITCH)) {
      if (args.hasSwitch(JSON_SWITCH)) {
        throw new Error(`"${WATCH_SWITCH}" cannot be combined with "${JSON_SWITCH}".`);
      }
      return this.watch(runExamples, context);
    }

    const { projectRoot, stdout, stderr } = context;
    const checker = new ProjectChecker(projectRoot, this.checkOptions);
    if (args.hasSwitch(JSON_SWITCH)) {
      const { ok } = await printJson(stdout, () => checker.check({ runExamples }));
      return ok ? EXIT_SUCCESS : EXIT_FAILURE;
    }

    const result = await checker.check({ runExamples });
    stderr.write(this.renderProblems(result));
    if (!result.ok) {
      return EXIT_FAILURE;
    }
    const { passed, total } = result.examples;
    stdout.write(
      runExamples
        ? `Check passed: ${passed}/${total} examples passed\n`
        : "The rules pass. The examples did not run.\n",
    );
    return EXIT_SUCCESS;
  }

  /** Checks in a new process each time, until this one gets a signal to stop. */
  private async watch(
    runExamples: boolean,
    { projectRoot, stdout, stderr }: CommandContext,
  ): Promise<number> {
    const checkArgs = ["check", ...(runExamples ? [] : [NO_EXAMPLES_SWITCH])];
    const watchedCheck = new WatchedCheck(projectRoot, {
      runCheck: async (signal) => {
        await this.cliProcess.runAttached(checkArgs, projectRoot, signal);
        stdout.write("Watching for changes...\n");
      },
      onError: (error) => {
        stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      },
    });

    watchedCheck.start();
    await waitForStopSignal();
    await watchedCheck.stop();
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
