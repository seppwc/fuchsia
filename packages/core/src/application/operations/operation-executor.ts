import type { DomainEvent } from "../../domain/events/event";
import { createCallContext } from "../call-context";
import {
  EntryPointGate,
  identifyCall,
  type Admission,
  type Authenticate,
  type EntryPointCall,
  type IdentifiedCall,
} from "../entry-point";
import { executeOnce, findKeyProblem, type IdempotencyStore } from "./idempotency";
import type { OperationDefinition } from "./operation";
import { outcomeOf, runActivity, type ActivityHooks } from "../activity";
import {
  builtinFailure,
  toOutcome,
  type Failure,
  type OperationOutcome,
  type Success,
} from "../outcome";
import { AdapterRegistry } from "../ports/adapter-registry";
import type { PortAdapter, PortKind } from "../ports/ports";
import type { EventDispatcherPort, EventRecorderPort } from "../events/event-ports";
import type { TransactionPort } from "../transaction";
import { RepositoryConflictError, UnitOfWork } from "../unit-of-work";

export interface OperationExecutorOptions extends ActivityHooks {
  readonly operations: Readonly<Record<string, OperationDefinition>>;
  readonly adapters?: readonly PortAdapter<unknown, PortKind>[];
  readonly authenticate?: Authenticate;
  readonly transaction?: TransactionPort;
  readonly eventDispatcher?: EventDispatcherPort;
  /** Runs before the commit, so it needs a `transaction`. */
  readonly eventRecorder?: EventRecorderPort;
  /** Accepts calls with an `idempotencyKey`. Needs a `transaction`. */
  readonly idempotency?: IdempotencyStore;
  readonly onError?: (error: unknown, call: EntryPointCall) => void;
}

/** Thrown inside the transaction so that a returned failure rolls it back. */
class CommandFailedError extends Error {
  readonly failure: Failure;

  constructor(failure: Failure) {
    super(`Command failed with "${failure.error}".`);
    this.name = "CommandFailedError";
    this.failure = failure;
  }
}

type AdmittedOperation = Extract<Admission<OperationDefinition>, { admitted: true }>;

/** Runs operations without HTTP. */
export class OperationExecutor {
  private readonly gate: EntryPointGate<OperationDefinition>;
  private readonly adapters: AdapterRegistry;
  private readonly transaction?: TransactionPort;
  private readonly eventDispatcher?: EventDispatcherPort;
  private readonly eventRecorder?: EventRecorderPort;
  private readonly idempotency?: IdempotencyStore;
  private readonly activityHooks: ActivityHooks;
  private readonly onError?: (error: unknown, call: EntryPointCall) => void;

  constructor(options: OperationExecutorOptions) {
    if (options.eventRecorder && !options.transaction) {
      throw new Error("Recording events requires a transaction.");
    }
    if (options.idempotency && !options.transaction) {
      throw new Error("Idempotency keys require a transaction.");
    }
    this.adapters = new AdapterRegistry(options.adapters);
    this.gate = new EntryPointGate({
      label: "Operation",
      definitions: options.operations,
      schemaOf: ({ schema }) => schema,
      adapters: this.adapters,
      authenticate: options.authenticate,
    });
    this.transaction = options.transaction;
    this.eventDispatcher = options.eventDispatcher;
    this.eventRecorder = options.eventRecorder;
    this.idempotency = options.idempotency;
    this.activityHooks = options;
    this.onError = options.onError;
  }

  async execute(request: EntryPointCall): Promise<OperationOutcome> {
    const call = identifyCall(request);
    const { name, requestId, headers } = call;
    const reportError = (error: unknown) => this.onError?.(error, call);
    try {
      return await runActivity(
        this.activityHooks,
        reportError,
        { kind: "operation", name, requestId, headers },
        () => this.admitAndRun(call),
        outcomeOf,
      );
    } catch (error) {
      reportError(error);
      return builtinFailure("internal");
    }
  }

  private async admitAndRun(call: IdentifiedCall): Promise<OperationOutcome> {
    const admission = await this.gate.admit(call);
    if (!admission.admitted) {
      return admission.failure;
    }
    const { definition, context } = admission;
    if (definition.kind === "command") {
      return this.executeCommand(call, admission);
    }
    const uses = this.adapters.bindUses(definition.uses, createCallContext(call));
    return toOutcome(definition.schema, await definition.run({ ...context, uses }));
  }

  private async executeCommand(
    call: IdentifiedCall,
    { definition, context }: AdmittedOperation,
  ): Promise<OperationOutcome> {
    const keyProblem = findKeyProblem(call, this.idempotency);
    if (keyProblem) {
      return keyProblem;
    }
    let unitOfWork: UnitOfWork | undefined;

    const runCommand = async (tx: unknown): Promise<Success> => {
      unitOfWork = new UnitOfWork(tx);
      const uses = unitOfWork.bindUses(definition.uses, this.adapters, createCallContext(call));
      const outcome = toOutcome(definition.schema, await definition.run({ ...context, uses }));
      if (!outcome.ok) {
        throw new CommandFailedError(outcome);
      }
      if (unitOfWork.events.length > 0) {
        await this.eventRecorder?.record(unitOfWork.events, tx, call.requestId);
      }
      return outcome;
    };

    const runInTransaction = async (tx: unknown): Promise<Success> => {
      const { idempotencyKey, name } = call;
      if (!this.idempotency || idempotencyKey === undefined) {
        return runCommand(tx);
      }
      const { input, actor } = context;
      const outcome = await executeOnce(
        this.idempotency,
        { name, idempotencyKey, actor, input, output: definition.schema.output },
        tx,
        () => runCommand(tx),
      );
      if (!outcome.ok) {
        throw new CommandFailedError(outcome);
      }
      return outcome;
    };

    try {
      const outcome = this.transaction
        ? await this.transaction.run(runInTransaction)
        : await runInTransaction(undefined);
      await this.dispatchEvents(call, unitOfWork?.events ?? []);
      return outcome;
    } catch (error) {
      unitOfWork?.rollback();
      if (error instanceof CommandFailedError) {
        return error.failure;
      }
      if (error instanceof RepositoryConflictError) {
        return builtinFailure("conflict");
      }
      throw error;
    }
  }

  /** The command has committed, so a dispatch error is reported, not returned. */
  private async dispatchEvents(
    call: IdentifiedCall,
    events: readonly DomainEvent[],
  ): Promise<void> {
    if (!this.eventDispatcher || events.length === 0) {
      return;
    }
    try {
      await this.eventDispatcher.dispatch(events, call.requestId);
    } catch (error) {
      this.onError?.(error, call);
    }
  }
}
