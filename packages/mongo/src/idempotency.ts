import type { CommandReceipt, IdempotencyStore } from "fuchsiajs/runtime";
import type { ClientSession, Db } from "mongodb";

interface IdempotencyDocument {
  readonly _id: string;
  /** JSON. Missing until the command has succeeded. */
  readonly receipt?: string;
  readonly createdAt: Date;
}

/**
 * Remembers commands in the collection `fuchsia_idempotency`. Use it with
 * `mongoTransaction()`, on the same database.
 */
export function mongoIdempotency(database: Db): IdempotencyStore {
  const commands = database.collection<IdempotencyDocument>(
    "fuchsia_idempotency",
  );
  return {
    async reserve(key, tx) {
      // While another transaction holds the key, this one fails and is run again.
      const existing = await commands.findOneAndUpdate(
        { _id: key },
        { $setOnInsert: { createdAt: new Date() } },
        {
          upsert: true,
          returnDocument: "before",
          session: tx as ClientSession,
        },
      );
      if (!existing) {
        return null;
      }
      if (existing.receipt === undefined) {
        throw new Error(
          "An idempotency key was reserved, but its receipt was not saved.",
        );
      }
      return JSON.parse(existing.receipt) as CommandReceipt;
    },
    async save(key, receipt, tx) {
      await commands.updateOne(
        { _id: key },
        { $set: { receipt: JSON.stringify(receipt) } },
        { session: tx as ClientSession },
      );
    },
  };
}
