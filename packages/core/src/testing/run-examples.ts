import { isGuard } from "../application/guard";
import {
  type Actor,
  type ExampleExpect,
  type OperationDefinition,
  type OperationExample,
} from "../application/operation";
import { OperationExecutor, type RpcOutcome } from "../application/operation-executor";
import {
  isPage,
  type PageDefinition,
  type PageExample,
  type PageExampleExpect,
  type Renderer,
  type TemplateRenderer,
} from "../application/page";
import { PageExecutor, type PageOutcome } from "../application/page-executor";
import type { Port, PortAdapter, PortKind } from "../application/ports";
import type { Schema } from "../schema/t";
import { HtmlTemplateRenderer } from "../template/html-renderer";

type AnyExample = OperationExample<
  unknown,
  unknown,
  Record<string, Schema<unknown>>,
  Record<string, Port<unknown, PortKind>>
>;

type AnyPageExample = PageExample<
  unknown,
  unknown,
  Record<string, Schema<unknown>>,
  Record<string, Port<unknown, PortKind>>
>;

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

export interface RunExamplesResult {
  readonly ok: boolean;
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly failures: readonly ExampleFailure[];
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

function buildFakeImplementation(
  operationName: string,
  exampleName: string,
  useName: string,
  portDef: Port<unknown, PortKind>,
  stub: Readonly<Record<string, unknown>> | undefined,
): Record<string, (...args: never[]) => unknown> {
  const impl: Record<string, (...args: never[]) => unknown> = {};

  if (stub) {
    for (const [methodName, stubValue] of Object.entries(stub)) {
      impl[methodName] =
        typeof stubValue === "function"
          ? (stubValue as (...args: never[]) => unknown)
          : () => stubValue;
    }
  }

  if (portDef.allowedMethods) {
    for (const methodName of portDef.allowedMethods) {
      if (typeof impl[methodName] !== "function") {
        impl[methodName] = () => {
          throw new Error(
            `Example "${exampleName}" on "${operationName}" called unstubbed method "${useName}.${methodName}".`,
          );
        };
      }
    }
    return impl;
  }

  return new Proxy(impl, {
    get(target, prop) {
      if (typeof prop === "string" && !(prop in target)) {
        return () => {
          throw new Error(
            `Example "${exampleName}" on "${operationName}" called unstubbed method "${useName}.${prop}".`,
          );
        };
      }
      return Reflect.get(target, prop, target);
    },
  });
}

function buildExampleAdapters(
  entryName: string,
  entry: ExampleRunnable,
  example: AnyExample | AnyPageExample,
): PortAdapter<unknown, PortKind>[] {
  const adaptersByToken = new Map<symbol, PortAdapter<unknown, PortKind>>();
  const given = example.given as
    | Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>
    | undefined;

  const registerUses = (uses: Readonly<Record<string, Port<unknown, PortKind>>>) => {
    for (const [useName, portDef] of Object.entries(uses)) {
      if (adaptersByToken.has(portDef.token)) {
        continue;
      }
      const stub = given?.[useName];
      adaptersByToken.set(portDef.token, {
        kind: "adapter",
        port: portDef,
        implementation: buildFakeImplementation(
          entryName,
          example.name,
          useName,
          portDef,
          stub,
        ),
      });
    }
  };

  registerUses(entry.uses);
  if (isGuard(entry.access)) {
    registerUses(entry.access.uses);
  }

  return Array.from(adaptersByToken.values());
}

function assertErrorExpectation(
  targetName: string,
  exampleName: string,
  expected: { readonly error: string; readonly data?: unknown },
  actual:
    | { readonly ok: true; readonly data: unknown }
    | { readonly ok: false; readonly error: string; readonly data?: unknown },
): string | null {
  if (actual.ok) {
    return `Example "${exampleName}" on "${targetName}" expected error "${expected.error}", but succeeded with ${formatValue(actual.data)}.`;
  }

  if (actual.error !== expected.error) {
    return `Example "${exampleName}" on "${targetName}" expected error "${expected.error}", but got "${actual.error}".`;
  }

  if (expected.data !== undefined && !isDeepEqual(actual.data, expected.data)) {
    return `Example "${exampleName}" on "${targetName}" expected error "${expected.error}" with data ${formatValue(expected.data)}, but got ${formatValue(actual.data)}.`;
  }

  return null;
}

function assertOutcomeMatchesExpectation(
  operationName: string,
  example: {
    readonly name: string;
    readonly actor?: Actor | null;
    readonly expect: ExampleExpect<unknown, Record<string, Schema<unknown>>>;
  },
  outcome: RpcOutcome,
  caughtError: unknown,
): string | null {
  if (outcome.status === 500 && caughtError instanceof Error) {
    return `Example "${example.name}" on "${operationName}" threw: ${caughtError.message}`;
  }

  if ("output" in example.expect) {
    if (outcome.status !== 200 || !outcome.body.ok) {
      return `Example "${example.name}" on "${operationName}" expected output ${formatValue(example.expect.output)}, but got status ${outcome.status}: ${formatValue(outcome.body)}.`;
    }
    if (!isDeepEqual(outcome.body.data, example.expect.output)) {
      return `Example "${example.name}" on "${operationName}" expected output ${formatValue(example.expect.output)}, but got ${formatValue(outcome.body.data)}.`;
    }
    return null;
  }

  const actual = outcome.body.ok
    ? { ok: true as const, data: outcome.body.data }
    : {
        ok: false as const,
        error: outcome.body.error,
        data: "data" in outcome.body ? outcome.body.data : undefined,
      };
  return assertErrorExpectation(operationName, example.name, example.expect, actual);
}

function assertPageOutcomeMatchesExpectation(
  pageName: string,
  example: {
    readonly name: string;
    readonly actor?: Actor | null;
    readonly expect: PageExampleExpect<unknown, Record<string, Schema<unknown>>>;
  },
  outcome: PageOutcome,
  caughtError: unknown,
): string | null {
  if (outcome.status === 500 && caughtError instanceof Error) {
    return `Example "${example.name}" on "${pageName}" threw: ${caughtError.message}`;
  }

  if ("contains" in example.expect) {
    if (outcome.status !== 200) {
      return `Example "${example.name}" on "${pageName}" expected HTML containing ${formatValue(example.expect.contains)}, but got status ${outcome.status}: ${formatValue(outcome)}.`;
    }
    if (!outcome.html.includes(example.expect.contains)) {
      return `Example "${example.name}" on "${pageName}" expected HTML to contain ${formatValue(example.expect.contains)}, but got ${formatValue(outcome.html)}.`;
    }
    return null;
  }

  if ("data" in example.expect && !("error" in example.expect)) {
    if (outcome.status !== 200) {
      return `Example "${example.name}" on "${pageName}" expected data ${formatValue(example.expect.data)}, but got status ${outcome.status}: ${formatValue(outcome)}.`;
    }
    if (!isDeepEqual(outcome.data, example.expect.data)) {
      return `Example "${example.name}" on "${pageName}" expected data ${formatValue(example.expect.data)}, but got ${formatValue(outcome.data)}.`;
    }
    return null;
  }

  const actual =
    outcome.status === 200
      ? { ok: true as const, data: outcome.data }
      : {
          ok: false as const,
          error: outcome.error,
          data: "data" in outcome ? outcome.data : undefined,
        };
  return assertErrorExpectation(pageName, example.name, example.expect, actual);
}

export async function runExamples(
  entriesInput:
    | ReadonlyMap<string, ExampleRunnable>
    | Readonly<Record<string, ExampleRunnable>>,
  options?: RunExamplesOptions,
): Promise<RunExamplesResult> {
  const entries =
    entriesInput instanceof Map
      ? Array.from(entriesInput.entries())
      : Object.entries(entriesInput);

  let total = 0;
  let passed = 0;
  const failures: ExampleFailure[] = [];
  const defaultTemplateRenderer = options?.templateRenderer ?? new HtmlTemplateRenderer();

  for (const [entryName, entry] of entries) {
    if (isPage(entry)) {
      for (const example of entry.examples) {
        total += 1;
        let caughtError: unknown;
        const executor = new PageExecutor({
          pages: { [entryName]: entry },
          adapters: buildExampleAdapters(entryName, entry, example),
          templateRenderer: defaultTemplateRenderer,
          renderer: options?.renderer,
          onError(error) {
            caughtError = error;
          },
        });

        const outcome = await executor.execute({
          pageName: entryName,
          input: example.input,
          actor: example.actor ?? null,
        });

        const failureMessage = assertPageOutcomeMatchesExpectation(
          entryName,
          example,
          outcome,
          caughtError,
        );

        if (failureMessage) {
          failures.push({
            operationName: entryName,
            exampleName: example.name,
            message: failureMessage,
          });
        } else {
          passed += 1;
        }
      }
      continue;
    }

    for (const example of entry.examples) {
      total += 1;
      let caughtError: unknown;
      const executor = new OperationExecutor({
        operations: { [entryName]: entry },
        adapters: buildExampleAdapters(entryName, entry, example),
        onError(error) {
          caughtError = error;
        },
      });

      const outcome = await executor.execute({
        operationName: entryName,
        input: example.input,
        actor: example.actor ?? null,
      });

      const failureMessage = assertOutcomeMatchesExpectation(
        entryName,
        example,
        outcome,
        caughtError,
      );

      if (failureMessage) {
        failures.push({
          operationName: entryName,
          exampleName: example.name,
          message: failureMessage,
        });
      } else {
        passed += 1;
      }
    }
  }

  return {
    ok: failures.length === 0,
    total,
    passed,
    failed: failures.length,
    failures,
  };
}
