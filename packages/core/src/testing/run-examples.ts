import { isGuard } from "../application/access/guard";
import {
  isOperation,
  type ExampleExpect,
  type OperationDefinition,
} from "../application/operations/operation";
import { OperationExecutor } from "../application/operations/operation-executor";
import type { Failure, OperationOutcome } from "../application/outcome";
import {
  isPage,
  type PageDefinition,
  type PageExampleExpect,
  type Renderer,
  type TemplateRenderer,
} from "../application/pages/page";
import { PageExecutor, type PageOutcome } from "../application/pages/page-executor";
import { isSaga, type SagaDefinition } from "../application/sagas/saga";
import { isSubscriber, type SubscriberDefinition } from "../application/subscribers/subscriber";
import type { Schema } from "../schema/t";
import { fileTemplateLoader } from "../node/template-file";
import { HtmlTemplateRenderer } from "../template/html-renderer";
import { canSave, ExampleAdapters, type PortStubs, type RecordedSave } from "./example-adapters";
import { describeMismatch, formatValue } from "./mismatch";
import { runSagaExample } from "./run-saga-example";
import { runSubscriberExample } from "./run-subscriber-example";

type AnyErrors = Record<string, Schema<unknown>>;
export type ExampleRunnable =
  | OperationDefinition
  | PageDefinition
  | SagaDefinition
  | SubscriberDefinition;

export interface RunExamplesOptions<TView = unknown> {
  readonly templateRenderer?: TemplateRenderer;
  readonly renderer?: Renderer<TView>;
}

export interface ExampleFailure {
  readonly operationName: string;
  readonly exampleName: string;
  readonly message: string;
}

export interface UncoveredError {
  readonly operationName: string;
  readonly error: string;
}

export interface RunExamplesResult {
  readonly ok: boolean;
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly failures: readonly ExampleFailure[];
  /** Declared errors that no example expects. They do not affect `ok`. */
  readonly uncoveredErrors: readonly UncoveredError[];
}

function checkExpectedError(
  expected: { readonly error: string; readonly data?: unknown },
  outcome: { readonly ok: true; readonly data: unknown } | Failure,
): string | null {
  if (outcome.ok) {
    return `expected error "${expected.error}", but succeeded with ${formatValue(outcome.data)}`;
  }
  if (outcome.error !== expected.error) {
    return `expected error "${expected.error}", but got "${outcome.error}"`;
  }
  return expected.data === undefined
    ? null
    : describeMismatch(`error "${expected.error}" with data`, expected.data, outcome.data);
}

function checkOperationOutcome(
  operation: OperationDefinition,
  expected: ExampleExpect<unknown, AnyErrors>,
  outcome: OperationOutcome,
  recordedSave: RecordedSave | null,
): string | null {
  if ("error" in expected) {
    const mismatch = checkExpectedError(expected, outcome);
    const savedBeforeFailing = recordedSave !== null && expected.error !== "conflict";
    return (
      mismatch ??
      (savedBeforeFailing ? "saved an aggregate before failing; check failures first" : null)
    );
  }
  if (!outcome.ok) {
    return `expected output ${formatValue(expected.output)}, but got ${formatValue(outcome)}`;
  }
  if (canSave(operation.uses) && expected.saved === undefined) {
    return `must declare expect.saved: the saved state, or null; it saved ${formatValue(recordedSave?.state ?? null)}`;
  }
  return (
    describeMismatch("output", expected.output, outcome.data) ??
    describeMismatch("saved state", expected.saved ?? null, recordedSave?.state ?? null) ??
    describeMismatch("events", expected.events ?? [], recordedSave?.events ?? [])
  );
}

function checkPageOutcome(
  expected: PageExampleExpect<unknown, AnyErrors>,
  outcome: PageOutcome,
): string | null {
  if ("error" in expected) {
    return checkExpectedError(expected, outcome);
  }
  if (!outcome.ok) {
    return `expected ${formatValue(expected)}, but got ${formatValue(outcome)}`;
  }
  if ("data" in expected) {
    return describeMismatch("data", expected.data, outcome.data);
  }
  return outcome.html.includes(expected.contains)
    ? null
    : `expected HTML to contain ${formatValue(expected.contains)}, but got ${formatValue(outcome.html)}`;
}

/** Runs one example and returns why it failed, or `null`. */
async function runExample<TView>(
  name: string,
  entry: OperationDefinition | PageDefinition,
  example: (OperationDefinition | PageDefinition)["examples"][number],
  options: RunExamplesOptions<TView>,
): Promise<string | null> {
  const fakes = new ExampleAdapters(
    isGuard(entry.access) ? [entry.uses, entry.access.uses] : [entry.uses],
    example.given as PortStubs | undefined,
  );
  const thrownErrors: unknown[] = [];
  const executorOptions = {
    adapters: fakes.adapters,
    onError: (error: unknown) => thrownErrors.push(error),
  };
  const call = { name, input: example.input, actor: example.actor ?? null };

  let mismatch: string | null;
  if (isPage(entry)) {
    const executor = new PageExecutor({
      ...executorOptions,
      pages: { [name]: entry },
      templateLoader: fileTemplateLoader,
      templateRenderer: options.templateRenderer ?? new HtmlTemplateRenderer(),
      renderer: options.renderer,
    });
    const expected = example.expect as PageExampleExpect<unknown, AnyErrors>;
    mismatch = checkPageOutcome(expected, await executor.execute(call));
  } else {
    // An internal query has no other caller than a contract, so the executor would not run it.
    const executable =
      entry.access === "internal" ? { ...entry, access: "public" as const } : entry;
    const executor = new OperationExecutor({ ...executorOptions, operations: { [name]: executable } });
    const expected = example.expect as ExampleExpect<unknown, AnyErrors>;
    const outcome = await executor.execute(call);
    mismatch = checkOperationOutcome(entry, expected, outcome, fakes.recordedSave);
  }

  const [thrown] = thrownErrors;
  return thrown === undefined
    ? mismatch
    : `threw: ${thrown instanceof Error ? thrown.message : String(thrown)}`;
}

function findUncoveredErrors(operationName: string, entry: ExampleRunnable): UncoveredError[] {
  if (isSubscriber(entry)) {
    return [];
  }
  const covered = new Set(
    entry.examples.map(({ expect }) => ("error" in expect ? expect.error : undefined)),
  );
  return Object.keys(isOperation(entry) ? entry.schema.errors : entry.errors)
    .filter((error) => !covered.has(error))
    .map((error) => ({ operationName, error }));
}

interface ExampleRun {
  readonly exampleName: string;
  readonly run: () => Promise<string | null>;
}

function planRuns<TView>(
  name: string,
  entry: ExampleRunnable,
  options: RunExamplesOptions<TView>,
): ExampleRun[] {
  if (isSaga(entry)) {
    return entry.examples.map((example) => ({
      exampleName: example.name,
      run: () => runSagaExample(name, entry, example),
    }));
  }
  if (isSubscriber(entry)) {
    return entry.examples.map((example) => ({
      exampleName: example.name,
      run: () => runSubscriberExample(name, entry, example),
    }));
  }
  return entry.examples.map((example) => ({
    exampleName: example.name,
    run: () => runExample(name, entry, example, options),
  }));
}

/**
 * Runs the `examples` of operations, pages, sagas, and subscribers in memory, against the port
 * stubs in `given`. Repository saves succeed unless `given` stubs a conflict.
 */
export async function runExamples<TView = unknown>(
  entries: Readonly<Record<string, ExampleRunnable>>,
  options: RunExamplesOptions<TView> = {},
): Promise<RunExamplesResult> {
  let total = 0;
  const failures: ExampleFailure[] = [];
  const uncoveredErrors: UncoveredError[] = [];

  for (const [operationName, entry] of Object.entries(entries)) {
    uncoveredErrors.push(...findUncoveredErrors(operationName, entry));
    for (const { exampleName, run } of planRuns(operationName, entry, options)) {
      total += 1;
      const problem = await run();
      if (problem !== null) {
        failures.push({
          operationName,
          exampleName,
          message: `Example "${exampleName}" on "${operationName}" ${problem}.`,
        });
      }
    }
  }

  return {
    ok: failures.length === 0,
    total,
    passed: total - failures.length,
    failed: failures.length,
    failures,
    uncoveredErrors,
  };
}
