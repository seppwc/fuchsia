import { join, resolve } from "node:path";
import { checkProject, type Diagnostic } from "@fuchsiajs/compiler";
import { loadContexts, runExamples, type RunExamplesResult } from "fuchsiajs";

export interface CheckCommandResult {
  readonly ok: boolean;
  readonly diagnostics: readonly Diagnostic[];
  readonly examples: RunExamplesResult;
  /** View pages. Their renderer is only known to the app's `serve()` call. */
  readonly skippedPages: readonly string[];
}

const NO_EXAMPLES: RunExamplesResult = {
  ok: true,
  total: 0,
  passed: 0,
  failed: 0,
  failures: [],
  uncoveredErrors: [],
};

function combineResults(first: RunExamplesResult, second: RunExamplesResult): RunExamplesResult {
  return {
    ok: first.ok && second.ok,
    total: first.total + second.total,
    passed: first.passed + second.passed,
    failed: first.failed + second.failed,
    failures: [...first.failures, ...second.failures],
    uncoveredErrors: [...first.uncoveredErrors, ...second.uncoveredErrors],
  };
}

export async function runCheckCommand(projectRoot: string): Promise<CheckCommandResult> {
  const root = resolve(projectRoot);
  const diagnostics = checkProject(root);
  if (diagnostics.length > 0) {
    return { ok: false, diagnostics, examples: NO_EXAMPLES, skippedPages: [] };
  }

  const { operations, pages } = await loadContexts(join(root, "src/contexts"));
  const pageEntries = Object.entries(pages);
  const templatePages = pageEntries.filter(([, page]) => page.template !== undefined);
  const viewPages = pageEntries.filter(([, page]) => page.template === undefined);
  const examples = combineResults(
    await runExamples(operations),
    await runExamples(Object.fromEntries(templatePages)),
  );

  return {
    ok: examples.ok,
    diagnostics,
    examples,
    skippedPages: viewPages.map(([pageName]) => pageName),
  };
}
