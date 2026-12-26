import { join, resolve } from "node:path";
import { checkProject, type Diagnostic } from "@fuchsiajs/compiler";
import {
  loadContexts,
  runExamples,
  type LoadedContexts,
  type RunExamplesResult,
} from "fuchsiajs";
import {
  EXIT_FAILURE,
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";

export class CheckCommand implements CliCommand {
  readonly names = ["check"];
  readonly usage = ["check"];

  async run(
    _args: readonly string[],
    { projectRoot, stdout, stderr }: CommandContext,
  ): Promise<number> {
    const root = resolve(projectRoot);
    const diagnostics = checkProject(root);
    if (diagnostics.length > 0) {
      stderr.write(this.renderDiagnostics(diagnostics));
      return EXIT_FAILURE;
    }

    const contexts = await loadContexts(join(root, "src/contexts"));
    const examples = await this.runAllExamples(contexts);
    stderr.write(
      this.renderProblems(examples) + this.renderSkippedPages(contexts),
    );
    if (!examples.ok) {
      return EXIT_FAILURE;
    }
    stdout.write(
      `Check passed: ${examples.passed}/${examples.total} examples passed\n`,
    );
    return EXIT_SUCCESS;
  }

  /** Leaves out view pages. Their renderer is only known to the app's `serve()` call. */
  private async runAllExamples({
    operations,
    pages,
  }: LoadedContexts): Promise<RunExamplesResult> {
    const templatePages = Object.entries(pages).filter(
      ([, page]) => page.template !== undefined,
    );
    // Run separately, because a page can have the same name as an operation.
    return this.combineResults(
      await runExamples(operations),
      await runExamples(Object.fromEntries(templatePages)),
    );
  }

  private combineResults(
    first: RunExamplesResult,
    second: RunExamplesResult,
  ): RunExamplesResult {
    return {
      ok: first.ok && second.ok,
      total: first.total + second.total,
      passed: first.passed + second.passed,
      failed: first.failed + second.failed,
      failures: [...first.failures, ...second.failures],
      uncoveredErrors: [...first.uncoveredErrors, ...second.uncoveredErrors],
    };
  }

  private renderDiagnostics(diagnostics: readonly Diagnostic[]): string {
    return diagnostics
      .map(({ file, line, column, rule, message, fix }) => {
        const location = line ? `:${line}:${column ?? 1}` : "";
        return `${file}${location} [${rule}] ${message}\n  fix: ${fix}\n`;
      })
      .join("");
  }

  private renderProblems({
    failures,
    uncoveredErrors,
  }: RunExamplesResult): string {
    return [
      ...failures.map(
        ({ operationName, exampleName, message }) =>
          `${operationName} (${exampleName}): ${message}\n`,
      ),
      ...uncoveredErrors.map(
        ({ operationName, error }) =>
          `warning: no example on "${operationName}" expects its declared error "${error}"\n`,
      ),
    ].join("");
  }

  private renderSkippedPages({ pages }: LoadedContexts): string {
    return Object.entries(pages)
      .filter(([, page]) => page.template === undefined)
      .map(
        ([pageName]) =>
          `warning: skipped the examples of "${pageName}"; run view pages with runExamples() and your renderer\n`,
      )
      .join("");
  }
}
