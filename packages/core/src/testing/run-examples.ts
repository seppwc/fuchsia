import type { AggregateInstance } from "../domain/aggregates/aggregate-types";
import type { DomainEvent } from "../domain/events/event";
import { isGuard } from "../application/access/guard";
import type { ExampleExpect, OperationDefinition } from "../application/operations/operation";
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
import type { Port, PortAdapter, PortKind, PortUses } from "../application/ports/ports";
import { isRepository, type RepositoryAggregateLike } from "../application/ports/repository";
import type { Schema } from "../schema/t";
import { fileTemplateLoader } from "../node/template-file";
import { HtmlTemplateRenderer } from "../template/html-renderer";

type AnyErrors = Record<string, Schema<unknown>>;
type PortStubs = Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>;
type FakePort = Record<string, (...args: never[]) => unknown>;

interface RecordedSave {
  readonly state: unknown;
  readonly events: readonly DomainEvent[];
}

export type ExampleRunnable = OperationDefinition | PageDefinition;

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

function isDeepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) {
    return true;
  }

  if (typeof left !== typeof right || left === null || right === null) {
    return false;
  }

  if (left instanceof Date && right instanceof Date) {
    return left.getTime() === right.getTime();
  }

  if (left instanceof RegExp && right instanceof RegExp) {
    return left.source === right.source && left.flags === right.flags;
  }

  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => isDeepEqual(item, right[index]));
  }

  if (typeof left === "object" && typeof right === "object") {
    const leftRecord = left as Record<string, unknown>;
    const rightRecord = right as Record<string, unknown>;
    const leftKeys = Object.keys(leftRecord);
    const rightKeys = Object.keys(rightRecord);

    if (leftKeys.length !== rightKeys.length) {
      return false;
    }

    for (const key of leftKeys) {
      if (!Object.prototype.hasOwnProperty.call(rightRecord, key)) {
        return false;
      }
      if (!isDeepEqual(leftRecord[key], rightRecord[key])) {
        return false;
      }
    }

    return true;
  }

  return false;
}

function formatValue(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function stubMethods(stubs: Readonly<Record<string, unknown>> = {}): FakePort {
  return Object.fromEntries(
    Object.entries(stubs).map(([methodName, stub]) => [
      methodName,
      typeof stub === "function" ? (stub as FakePort[string]) : () => stub,
    ]),
  );
}

/** Calls a method that has no stub: throws an error that names it. */
function failOnUnstubbedCalls(fake: FakePort, useName: string): FakePort {
  return new Proxy(fake, {
    get: (target, prop) =>
      typeof prop !== "string" || prop in target
        ? Reflect.get(target, prop, target)
        : () => {
            throw new Error(`called unstubbed method "${useName}.${prop}"`);
          },
  });
}

/**
 * Returns a new instance on each call, as a database does, so that an action in
 * one example does not change the instance that another example is given.
 */
function loadFreshInstances(
  stubbedGet: FakePort[string],
  aggregateDef: RepositoryAggregateLike,
): FakePort[string] {
  return async (...args) => {
    const loaded = await stubbedGet(...args);
    if (!aggregateDef.owns(loaded)) {
      return loaded;
    }
    const { state, version } = loaded as AggregateInstance<unknown>;
    return aggregateDef.rehydrate(state, version);
  };
}

/** Stands in for the adapters of one example and records what is saved. */
class ExampleAdapters {
  recordedSave: RecordedSave | null = null;
  private readonly adaptersByToken = new Map<symbol, PortAdapter<unknown, PortKind>>();

  constructor(entry: ExampleRunnable, stubs: PortStubs = {}) {
    this.addFakes(entry.uses, stubs);
    if (isGuard(entry.access)) {
      this.addFakes(entry.access.uses, stubs);
    }
  }

  get adapters(): readonly PortAdapter<unknown, PortKind>[] {
    return [...this.adaptersByToken.values()];
  }

  private addFakes(uses: PortUses, stubs: PortStubs): void {
    for (const [useName, targetPort] of Object.entries(uses)) {
      if (!this.adaptersByToken.has(targetPort.token)) {
        const fake = this.createFake(targetPort, stubs[useName]);
        this.adaptersByToken.set(targetPort.token, {
          kind: "adapter",
          port: targetPort,
          implementation: failOnUnstubbedCalls(fake, useName),
        });
      }
    }
  }

  private createFake(
    targetPort: Port<unknown, PortKind>,
    stubs: Readonly<Record<string, unknown>> | undefined,
  ): FakePort {
    const fake = stubMethods(stubs);
    if (!isRepository(targetPort)) {
      return fake;
    }

    const stubbedSave = fake.save as ((...args: unknown[]) => unknown) | undefined;
    const save = async (
      instance: AggregateInstance<unknown>,
      tx: unknown,
      events: readonly DomainEvent[],
    ): Promise<unknown> => {
      const result = await stubbedSave?.(instance, tx, events);
      this.recordedSave = { state: instance.state, events };
      return result;
    };
    return {
      ...fake,
      ...(fake.get ? { get: loadFreshInstances(fake.get, targetPort.aggregate) } : {}),
      save,
    };
  }
}

function canSave(entry: OperationDefinition): boolean {
  return Object.values(entry.uses).some(
    (candidate) =>
      isRepository(candidate) &&
      (candidate.allowedMethods === undefined || candidate.allowedMethods.includes("save")),
  );
}

function describeMismatch(label: string, expected: unknown, actual: unknown): string | null {
  return isDeepEqual(actual, expected)
    ? null
    : `expected ${label} ${formatValue(expected)}, but got ${formatValue(actual)}`;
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
  if (canSave(operation) && expected.saved === undefined) {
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
  entry: ExampleRunnable,
  example: ExampleRunnable["examples"][number],
  options: RunExamplesOptions<TView>,
): Promise<string | null> {
  const fakes = new ExampleAdapters(entry, example.given as PortStubs | undefined);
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
    const executor = new OperationExecutor({ ...executorOptions, operations: { [name]: entry } });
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
  const covered = new Set(
    entry.examples.map(({ expect }) => ("error" in expect ? expect.error : undefined)),
  );
  return Object.keys(entry.errors)
    .filter((error) => !covered.has(error))
    .map((error) => ({ operationName, error }));
}

/**
 * Runs the `examples` of operations and pages in memory, against the port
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
    for (const example of entry.examples) {
      total += 1;
      const problem = await runExample(operationName, entry, example, options);
      if (problem !== null) {
        failures.push({
          operationName,
          exampleName: example.name,
          message: `Example "${example.name}" on "${operationName}" ${problem}.`,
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
