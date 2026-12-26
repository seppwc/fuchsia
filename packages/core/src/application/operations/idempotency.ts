import { createHash } from "node:crypto";
import type { EntryPointCall } from "../entry-point";
import type { OperationDefinition } from "./operation";
import { builtinFailure, type Failure, type Success } from "../outcome";
import type { Actor } from "../access/roles";

/** What a command returned when it succeeded. */
export interface CommandReceipt {
  /** Identifies the input, so that a key cannot be reused for another request. */
  readonly inputHash: string;
  /** Has been through JSON when it comes from the store. */
  readonly output: unknown;
}

/** Remembers successful commands in the database of the aggregates. */
export interface IdempotencyStore {
  /**
   * Reserves `key` in `tx`, and returns `null`. If another transaction has
   * reserved it, waits for that one to end. If it committed, returns its receipt.
   */
  reserve(key: string, tx: unknown): Promise<CommandReceipt | null>;
  /** Stores the receipt for a key that `tx` has reserved. */
  save(key: string, receipt: CommandReceipt, tx: unknown): Promise<void>;
}

const MAX_KEY_LENGTH = 255;

function keyFailure(code: string, message: string): Failure {
  return builtinFailure("invalidInput", { issues: [{ path: [], code, message }] });
}

/** Returns why the idempotency key of a command cannot be used, if it has one. */
export function findKeyProblem(
  { idempotencyKey }: EntryPointCall,
  store: IdempotencyStore | undefined,
): Failure | null {
  if (idempotencyKey === undefined) {
    return null;
  }
  if (!store) {
    return keyFailure("idempotency_unsupported", "This app does not support idempotency keys");
  }
  if (idempotencyKey === "" || idempotencyKey.length > MAX_KEY_LENGTH) {
    return keyFailure(
      "invalid_idempotency_key",
      `Expected an idempotency key of 1 to ${MAX_KEY_LENGTH} characters`,
    );
  }
  return null;
}

export interface IdempotentCommand {
  readonly name: string;
  readonly idempotencyKey: string;
  readonly actor: Actor | null;
  readonly input: unknown;
  readonly output: OperationDefinition["output"];
}

/** Runs `execute` in `tx`, or returns what it returned for the same key before. */
export async function executeOnce(
  store: IdempotencyStore,
  { name, idempotencyKey, actor, input, output }: IdempotentCommand,
  tx: unknown,
  execute: () => Promise<Success>,
): Promise<Success | Failure> {
  // Callers choose their keys, so one must not see the results of another.
  const key = JSON.stringify([name, actor?.id ?? null, idempotencyKey]);
  const inputHash = createHash("sha256").update(JSON.stringify(input) ?? "").digest("hex");

  const receipt = await store.reserve(key, tx);
  if (!receipt) {
    const outcome = await execute();
    await store.save(key, { inputHash, output: outcome.data }, tx);
    return outcome;
  }
  if (receipt.inputHash !== inputHash) {
    return keyFailure(
      "idempotency_key_reused",
      "This idempotency key was used before, with another input",
    );
  }
  const restored = output.parse(receipt.output);
  if (!restored.ok) {
    throw new Error(`The stored output of "${name}" no longer matches its schema.`);
  }
  return { ok: true, data: restored.value };
}
