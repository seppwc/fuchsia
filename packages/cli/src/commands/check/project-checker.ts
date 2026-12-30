import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  checkProject,
  loadProjectConfig,
  type CheckProjectOptions,
  type Diagnostic,
} from "@fuchsiajs/compiler";
import {
  loadContexts,
  loadPages,
  runExamples,
  type LoadedContexts,
  type RunExamplesResult,
} from "fuchsiajs";
import { enableAliases } from "../../import-aliases/enable-aliases";

export interface ProjectCheckResult {
  readonly ok: boolean;
  /** Those with `failsFrom` are warnings, which do not affect `ok`. */
  readonly diagnostics: readonly Diagnostic[];
  readonly examples: RunExamplesResult;
  /** View pages. Their renderer is only known to the `app()` call. */
  readonly skippedPages: readonly string[];
  /** The rules that `fuchsia.config.json` turns off. */
  readonly disabledRules: readonly string[];
}

const NO_EXAMPLES: RunExamplesResult = {
  ok: true,
  total: 0,
  passed: 0,
  failed: 0,
  failures: [],
  uncoveredErrors: [],
};

/** Runs the compiler rules on a project and, if there are only warnings, its examples. */
export class ProjectChecker {
  private readonly root: string;

  constructor(
    projectRoot: string,
    private readonly options: CheckProjectOptions = {},
  ) {
    this.root = resolve(projectRoot);
  }

  async check(): Promise<ProjectCheckResult> {
    const { disabledRules } = loadProjectConfig(this.root);
    const diagnostics = checkProject(this.root, this.options);
    if (diagnostics.some(({ failsFrom }) => failsFrom === undefined)) {
      return {
        ok: false,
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
    await enableAliases();
    const contexts = await loadContexts(join(this.root, "src/contexts"));
    const pagesDir = join(this.root, "src/pages");
    const sitePages = existsSync(pagesDir) ? await loadPages(pagesDir) : {};
    return { ...contexts, pages: { ...contexts.pages, ...sitePages } };
  }

  private async runAllExamples({
    operations,
    pages,
    sagas,
  }: LoadedContexts): Promise<RunExamplesResult> {
    const templatePages = Object.entries(pages).filter(
      ([, page]) => page.template !== undefined,
    );
    // Run separately, because an operation, a page, and a saga can have the same name.
    return this.combineResults(
      await runExamples(operations),
      await runExamples(Object.fromEntries(templatePages)),
      await runExamples(sagas),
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
