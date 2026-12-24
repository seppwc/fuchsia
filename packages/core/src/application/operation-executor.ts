import type { DomainEvent } from "../domain/event";
import { ok } from "../domain/result";
import type { ValidationIssue } from "../schema/t";
import {
  evaluateOperationAccess,
  type Actor,
  type OperationDefinition,
} from "./operation";
import {
  createOperationFailFn,
  invalidInputOutcome,
  mapOperationOutcome,
} from "./operation-result";
import { bindPort, type PortAdapter, type PortKind } from "./ports";

export interface RpcCall {
  readonly operationName: string;
  readonly input: unknown;
  readonly actor?: Actor | null;
  readonly headers?: Readonly<Record<string, string | string[] | undefined>>;
}

export interface AuthPort {
  resolveActor(call: RpcCall): Promise<Actor | null> | Actor | null;
}

export interface TransactionPort {
  run<T>(fn: (tx: unknown) => Promise<T>): Promise<T>;
}

export interface EventDispatcherPort {
  dispatch(events: readonly DomainEvent[]): Promise<void> | void;
}

export type RpcSuccessOutcome = {
  readonly status: 200;
  readonly body: { readonly ok: true; readonly data: unknown };
};

export type RpcErrorOutcome =
  | {
      readonly status: 400;
      readonly body: {
        readonly ok: false;
        readonly error: "invalidInput";
        readonly data: { readonly issues: readonly ValidationIssue[] };
      };
    }
  | {
      readonly status: 401;
      readonly body: { readonly ok: false; readonly error: "unauthenticated" };
    }
  | {
      readonly status: 403;
      readonly body: { readonly ok: false; readonly error: "forbidden" };
    }
  | {
      readonly status: 404;
      readonly body: { readonly ok: false; readonly error: "notFound" };
    }
  | {
      readonly status: 409;
      readonly body: { readonly ok: false; readonly error: "conflict" };
    }
  | {
      readonly status: 422;
      readonly body: {
        readonly ok: false;
        readonly error: string;
        readonly data: unknown;
      };
    }
  | {
      readonly status: 500;
      readonly body: { readonly ok: false; readonly error: "internal" };
    };

export type RpcOutcome = RpcSuccessOutcome | RpcErrorOutcome;

export interface OperationExecutorOptions {
  readonly operations:
    | ReadonlyMap<string, OperationDefinition>
    | Readonly<Record<string, OperationDefinition>>;
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  readonly auth?: AuthPort;
  readonly transaction?: TransactionPort;
  readonly onError?: (error: unknown, call: RpcCall) => void;
}

export class OperationExecutor {
  private readonly operations: ReadonlyMap<string, OperationDefinition>;
  private readonly boundUsesByOperation: ReadonlyMap<string, Record<string, unknown>>;
  private readonly auth?: AuthPort;
  private readonly transaction?: TransactionPort;
  private readonly onError?: (error: unknown, call: RpcCall) => void;

  constructor(options: OperationExecutorOptions) {
    this.operations =
      options.operations instanceof Map
        ? options.operations
        : new Map(Object.entries(options.operations));

    const adaptersByToken = new Map<symbol, unknown>();
    for (const entry of options.adapters ?? []) {
      adaptersByToken.set(entry.port.token, entry.implementation);
    }

    const boundUsesMap = new Map<string, Record<string, unknown>>();
    for (const [operationName, operation] of this.operations) {
      boundUsesMap.set(
        operationName,
        bindOperationUses(operationName, operation, adaptersByToken),
      );
    }

    this.boundUsesByOperation = boundUsesMap;
    this.auth = options.auth;
    this.transaction = options.transaction;
    this.onError = options.onError;
  }

  async execute(call: RpcCall): Promise<RpcOutcome> {
    try {
      const operation = this.operations.get(call.operationName);
      if (!operation) {
        return { status: 404, body: { ok: false, error: "notFound" } };
      }

      const actor = this.auth ? await this.auth.resolveActor(call) : (call.actor ?? null);
      const accessResult = evaluateOperationAccess(operation.access, actor);
      if (!accessResult.allowed) {
        return accessResult.reason === "unauthenticated"
          ? { status: 401, body: { ok: false, error: "unauthenticated" } }
          : { status: 403, body: { ok: false, error: "forbidden" } };
      }

      const parsedInput = operation.input.parse(call.input);
      if (!parsedInput.ok) {
        return invalidInputOutcome(parsedInput.issues);
      }

      const uses = this.boundUsesByOperation.get(call.operationName) ?? {};
      const fail = createOperationFailFn(operation.errors);
      const runContext = {
        input: parsedInput.value,
        actor,
        subject: undefined,
        uses,
        ok,
        fail,
      };

      const result =
        operation.kind === "command" && this.transaction
          ? await this.transaction.run(async () => operation.run(runContext))
          : await operation.run(runContext);

      return mapOperationOutcome(operation, result);
    } catch (error) {
      this.onError?.(error, call);
      return { status: 500, body: { ok: false, error: "internal" } };
    }
  }
}

function bindOperationUses(
  operationName: string,
  operation: OperationDefinition,
  adaptersByToken: ReadonlyMap<symbol, unknown>,
): Record<string, unknown> {
  const uses: Record<string, unknown> = {};
  for (const [key, portDef] of Object.entries(operation.uses)) {
    if (!adaptersByToken.has(portDef.token)) {
      throw new Error(
        `Operation "${operationName}" requires an adapter for port "${portDef.name}" (uses.${key}).`,
      );
    }
    const impl = adaptersByToken.get(portDef.token);
    uses[key] = bindPort(portDef, impl);
  }
  return uses;
}
