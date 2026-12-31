import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  checkProject,
  loadProjectConfig,
  loadTeamRules,
  type CheckedDiagnostic,
  type CheckProjectOptions,
} from "@fuchsiajs/compiler";
import { runExamples, type RunExamplesResult } from "fuchsiajs";
import { loadContexts, loadPages, type LoadedContexts } from "fuchsiajs/runtime";
import { enableAliases } from "../../import-aliases/enable-aliases";

export interface ProjectCheckResult {
  readonly ok: boolean;
  /** Warnings do not affect `ok`. */
  readonly diagnostics: readonly CheckedDiagnostic[];
  readonly examples: RunExamplesResult;
  /** View pages. Their renderer is only known to the `app()` call. */
  readonly skippedPages: readonly string[];
  /** The rules that `fuchsia.config.json` turns off. */
  readonly disabledRules: readonly string[];
}

export interface ProjectCheckOptions {
  /** Set to `false` to only run the rules. */
  readonly runExamples?: boolean;
}

const NO_EXAMPLES: RunExamplesResult = {
  ok: true,
  total: 0,
  passed: 0,
  failed: 0,
  failures: [],
  uncoveredErrors: [],
};

/** Runs the built-in rules and those of the team on a project and, if there are only warnings, its examples. */
export class ProjectChecker {
  private readonly root: string;

  constructor(
    projectRoot: string,
    private readonly options: CheckProjectOptions = {},
  ) {
    this.root = resolve(projectRoot);
  }

  async check({ runExamples = true }: ProjectCheckOptions = {}): Promise<ProjectCheckResult> {
    const { disabledRules } = loadProjectConfig(this.root);
    await enableAliases();
    const teamRules = await loadTeamRules(this.root);
    const diagnostics = checkProject(this.root, {
      ...this.options,
      extraRules: [...(this.options.extraRules ?? []), ...teamRules],
    });
    const hasErrors = diagnostics.some(({ severity }) => severity === "error");
    if (hasErrors || !runExamples) {
      return {
        ok: !hasErrors,
        diagnostics,
        examples: NO_EXAMPLES,
        skippedPages: [],
        disabledRules,
      };
    }

    const contexts = await this.loadDefinitions();
    const examples = await this.runAllExamples(contexts);
    return {
      ok: examples.ok,
      diagnostics,
      examples,
      skippedPages: this.findViewPages(contexts),
      disabledRules,
    };
  }

  private async loadDefinitions(): Promise<LoadedContexts> {
    const contexts = await loadContexts(join(this.root, "src/contexts"));
    const pagesDir = join(this.root, "src/pages");
    const sitePages = existsSync(pagesDir) ? await loadPages(pagesDir) : {};
    return { ...contexts, pages: { ...contexts.pages, ...sitePages } };
  }

  private async runAllExamples({
    operations,
    pages,
    sagas,
    subscribers,
  }: LoadedContexts): Promise<RunExamplesResult> {
    const templatePages = Object.entries(pages).filter(
      ([, page]) => page.template !== undefined,
    );
    // Run separately, because an operation, a page, a saga, and a subscriber can have the same name.
    return this.combineResults(
      await runExamples(operations),
      await runExamples(Object.fromEntries(templatePages)),
      await runExamples(sagas),
      await runExamples(subscribers),
    );
  }

  private findViewPages({ pages }: LoadedContexts): string[] {
    return Object.entries(pages)
      .filter(([, page]) => page.template === undefined)
      .map(([pageName]) => pageName);
  }

  private combineResults(
    ...results: readonly RunExamplesResult[]
  ): RunExamplesResult {
    return results.reduce((first, second) => ({
      ok: first.ok && second.ok,
      total: first.total + second.total,
      passed: first.passed + second.passed,
      failed: first.failed + second.failed,
      failures: [...first.failures, ...second.failures],
      uncoveredErrors: [...first.uncoveredErrors, ...second.uncoveredErrors],
    }));
  }
}
