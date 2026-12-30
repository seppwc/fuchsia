import type { CliProcess } from "../../command-line/cli-process";
import type { TextOutput } from "../../command-line/cli-command";
import type { ProjectCheckResult } from "../check/project-checker";
import { renderDiagnostic } from "../check/render-diagnostic";
import { WatchedCheck } from "../check/watch/watched-check";

const LINE_PREFIX = "[fuchsia check]";
const RULES_CHECK = ["check", "--json", "--no-examples"];

/** Checks the rules beside the app of `fuchsia dev`, and only writes about problems. */
export class DevRulesCheck {
  private readonly watchedCheck: WatchedCheck;
  private hasProblems = false;

  constructor(
    private readonly projectRoot: string,
    private readonly cliProcess: CliProcess,
    private readonly output: TextOutput,
  ) {
    this.watchedCheck = new WatchedCheck(projectRoot, {
      runCheck: (signal) => this.checkRules(signal),
      onError: (error) => this.reportProblems(error instanceof Error ? error.message : String(error)),
    });
  }

  start(): void {
    this.watchedCheck.start();
  }

  stop(): Promise<void> {
    return this.watchedCheck.stop();
  }

  private async checkRules(signal: AbortSignal): Promise<void> {
    const json = await this.cliProcess.run(RULES_CHECK, this.projectRoot, signal);
    const { diagnostics }: ProjectCheckResult = JSON.parse(json);
    if (diagnostics.length > 0) {
      this.reportProblems(diagnostics.map(renderDiagnostic).join(""));
      return;
    }
    if (this.hasProblems) {
      this.hasProblems = false;
      this.write('The rules pass. Run "fuchsia check" to run the examples too.');
    }
  }

  private reportProblems(text: string): void {
    this.hasProblems = true;
    this.write(text);
  }

  private write(text: string): void {
    const lines = text.trimEnd().split("\n");
    this.output.write(lines.map((line) => `${LINE_PREFIX} ${line}\n`).join(""));
  }
}
