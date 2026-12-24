import type { DomainEvent } from "../domain/event";
import { ok } from "../domain/result";
import type { ValidationIssue } from "../schema/t";
import {
  guardDeny,
  isGuard,
  isGuardDeny,
  type GuardDenyReason,
} from "./guard";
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
import { bindPort, type Port, type PortAdapter, type PortKind } from "./ports";
import { bindUnitOfWorkUses, RepositoryConflictError, UnitOfWork } from "./unit-of-work";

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
  readonly eventDispatcher?: EventDispatcherPort;
  readonly onError?: (error: unknown, call: RpcCall) => void;
}

export class OperationExecutor {
  private readonly operations: ReadonlyMap<string, OperationDefinition>;
  private readonly adaptersByToken: ReadonlyMap<symbol, unknown>;
  private readonly boundUsesByOperation: ReadonlyMap<string, Record<string, unknown>>;
  private readonly boundGuardUsesByOperation: ReadonlyMap<string, Record<string, unknown>>;
  private readonly auth?: AuthPort;
  private readonly transaction?: TransactionPort;
  private readonly eventDispatcher?: EventDispatcherPort;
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
    this.adaptersByToken = adaptersByToken;

    const boundUsesMap = new Map<string, Record<string, unknown>>();
    const boundGuardUsesMap = new Map<string, Record<string, unknown>>();
    for (const [operationName, operation] of this.operations) {
      boundUsesMap.set(
        operationName,
        bindUsesRecord(`Operation "${operationName}"`, operation.uses, adaptersByToken),
      );
      if (isGuard(operation.access)) {
        boundGuardUsesMap.set(
          operationName,
          bindUsesRecord(
            `Guard on operation "${operationName}"`,
            operation.access.uses,
            adaptersByToken,
          ),
        );
      }
    }

    this.boundUsesByOperation = boundUsesMap;
    this.boundGuardUsesByOperation = boundGuardUsesMap;
    this.auth = options.auth;
    this.transaction = options.transaction;
    this.eventDispatcher = options.eventDispatcher;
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

      let subject: unknown = undefined;
      if (isGuard(operation.access)) {
        const parsedGuardInput = operation.access.input.parse(parsedInput.value);
        if (!parsedGuardInput.ok) {
          return invalidInputOutcome(parsedGuardInput.issues);
        }
        const guardUses = this.boundGuardUsesByOperation.get(call.operationName) ?? {};
        const guardResult = await operation.access.check({
          actor: actor as Actor,
          input: parsedGuardInput.value,
          uses: guardUses,
          deny: guardDeny,
        });
        if (isGuardDeny(guardResult)) {
          return mapGuardDenyOutcome(guardResult.reason);
        }
        subject = guardResult;
      }

      const fail = createOperationFailFn(operation.errors);

      if (operation.kind === "command") {
        let uow: UnitOfWork | undefined;
        try {
          const runWithUow = async (tx: unknown): Promise<unknown> => {
            uow = new UnitOfWork(tx);
            const prebound = this.boundUsesByOperation.get(call.operationName) ?? {};
            const uses = bindUnitOfWorkUses(
              operation.uses,
              prebound,
              this.adaptersByToken,
              uow,
            );
            return await operation.run({
              input: parsedInput.value,
              actor,
              subject,
              uses,
              ok,
              fail,
            });
          };

          const result = this.transaction
            ? await this.transaction.run(runWithUow)
            : await runWithUow(undefined);

          const outcome = mapOperationOutcome(operation, result);
          if (outcome.body.ok && this.eventDispatcher && uow && uow.events.length > 0) {
            try {
              await this.eventDispatcher.dispatch(uow.events);
            } catch (dispatchError) {
              this.onError?.(dispatchError, call);
            }
          }
          return outcome;
        } catch (error) {
          uow?.rollback();
          if (error instanceof RepositoryConflictError) {
            return { status: 409, body: { ok: false, error: "conflict" } };
          }
          throw error;
        }
      }

      const uses = this.boundUsesByOperation.get(call.operationName) ?? {};
      const result = await operation.run({
        input: parsedInput.value,
        actor,
        subject,
        uses,
        ok,
        fail,
      });

      return mapOperationOutcome(operation, result);
    } catch (error) {
      this.onError?.(error, call);
      return { status: 500, body: { ok: false, error: "internal" } };
    }
  }
}

function mapGuardDenyOutcome(reason: GuardDenyReason): RpcErrorOutcome {
  if (reason === "notFound") {
    return { status: 404, body: { ok: false, error: "notFound" } };
  }
  if (reason === "unauthenticated") {
    return { status: 401, body: { ok: false, error: "unauthenticated" } };
  }
  return { status: 403, body: { ok: false, error: "forbidden" } };
}

function bindUsesRecord(
  ownerLabel: string,
  usesRecord: Readonly<Record<string, Port<unknown, PortKind>>>,
  adaptersByToken: ReadonlyMap<symbol, unknown>,
): Record<string, unknown> {
  const uses: Record<string, unknown> = {};
  for (const [key, portDef] of Object.entries(usesRecord)) {
    if (!adaptersByToken.has(portDef.token)) {
      throw new Error(
        `${ownerLabel} requires an adapter for port "${portDef.name}" (uses.${key}).`,
      );
    }
    const impl = adaptersByToken.get(portDef.token);
    uses[key] = bindPort(portDef, impl);
  }
  return uses;
}
