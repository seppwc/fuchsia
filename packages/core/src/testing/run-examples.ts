import { isGuard } from "../application/guard";
import {
  type Actor,
  type ExampleExpect,
  type OperationDefinition,
  type OperationExample,
} from "../application/operation";
import { OperationExecutor, type RpcOutcome } from "../application/operation-executor";
import type { Port, PortAdapter, PortKind } from "../application/ports";
import type { Schema } from "../schema/t";

type AnyExample = OperationExample<
  unknown,
  unknown,
  Record<string, Schema<unknown>>,
  Record<string, Port<unknown, PortKind>>
>;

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
  operationName: string,
  operation: OperationDefinition,
  example: AnyExample,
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
          operationName,
          example.name,
          useName,
          portDef,
          stub,
        ),
      });
    }
  };

  registerUses(operation.uses);
  if (isGuard(operation.access)) {
    registerUses(operation.access.uses);
  }

  return Array.from(adaptersByToken.values());
}

function assertOutcomeMatchesExpectation(
  operationName: string,
  example: { readonly name: string; readonly actor?: Actor | null; readonly expect: ExampleExpect<unknown, Record<string, Schema<unknown>>> },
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

  if (outcome.body.ok) {
    return `Example "${example.name}" on "${operationName}" expected error "${example.expect.error}", but succeeded with ${formatValue(outcome.body.data)}.`;
  }

  if (outcome.body.error !== example.expect.error) {
    return `Example "${example.name}" on "${operationName}" expected error "${example.expect.error}", but got "${outcome.body.error}".`;
  }

  if (example.expect.data !== undefined) {
    const actualData = "data" in outcome.body ? outcome.body.data : undefined;
    if (!isDeepEqual(actualData, example.expect.data)) {
      return `Example "${example.name}" on "${operationName}" expected error "${example.expect.error}" with data ${formatValue(example.expect.data)}, but got ${formatValue(actualData)}.`;
    }
  }

  return null;
}

export async function runExamples(
  operations:
    | ReadonlyMap<string, OperationDefinition>
    | Readonly<Record<string, OperationDefinition>>,
): Promise<RunExamplesResult> {
  const entries =
    operations instanceof Map
      ? Array.from(operations.entries())
      : Object.entries(operations);

  let total = 0;
  let passed = 0;
  const failures: ExampleFailure[] = [];

  for (const [operationName, operation] of entries) {
    for (const example of operation.examples) {
      total += 1;
      let caughtError: unknown;
      const executor = new OperationExecutor({
        operations: { [operationName]: operation },
        adapters: buildExampleAdapters(operationName, operation, example),
        onError(error) {
          caughtError = error;
        },
      });

      const outcome = await executor.execute({
        operationName,
        input: example.input,
        actor: example.actor ?? null,
      });

      const failureMessage = assertOutcomeMatchesExpectation(
        operationName,
        example,
        outcome,
        caughtError,
      );

      if (failureMessage) {
        failures.push({
          operationName,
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
