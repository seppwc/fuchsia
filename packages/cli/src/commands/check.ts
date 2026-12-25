import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkProject, type Diagnostic } from "@fuchsiajs/compiler";
import { loadContexts, runExamples, type RunExamplesResult } from "fuchsiajs";

export interface CheckCommandResult {
  readonly ok: boolean;
  readonly diagnostics: readonly Diagnostic[];
  readonly examples: RunExamplesResult;
}

const EMPTY_EXAMPLES_RESULT: RunExamplesResult = {
  ok: true,
  total: 0,
  passed: 0,
  failed: 0,
  failures: [],
};

function combineResults(first: RunExamplesResult, second: RunExamplesResult): RunExamplesResult {
  return {
    ok: first.ok && second.ok,
    total: first.total + second.total,
    passed: first.passed + second.passed,
    failed: first.failed + second.failed,
    failures: [...first.failures, ...second.failures],
  };
}

function findContextsDir(projectRoot: string): string | null {
  const candidates = [join(projectRoot, "src/contexts"), join(projectRoot, "contexts")];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isDirectory()) {
      return candidate;
    }
  }
  return null;
}

export async function runCheckCommand(projectRoot: string): Promise<CheckCommandResult> {
  const root = resolve(projectRoot);
  const diagnostics = checkProject(root);

  if (diagnostics.length > 0) {
    return {
      ok: false,
      diagnostics,
      examples: EMPTY_EXAMPLES_RESULT,
    };
  }

  const contextsDir = findContextsDir(root);
  if (!contextsDir) {
    return {
      ok: true,
      diagnostics,
      examples: EMPTY_EXAMPLES_RESULT,
    };
  }

  const loaded = await loadContexts(contextsDir);
  // View pages are left out because their renderer is only known to the app's serve() call.
  const templatePages = new Map(
    [...loaded.pages].filter(([, page]) => page.template !== undefined),
  );
  const examples = combineResults(
    await runExamples(loaded.operations),
    await runExamples(templatePages),
  );

  return {
    ok: examples.ok,
    diagnostics,
    examples,
  };
}
