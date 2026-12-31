import type { CommandReceipt, IdempotencyStore } from "fuchsiajs/runtime";
import type { PostgresClient } from "./client";

// Waits while another transaction holds the same key.
const RESERVE = `
  INSERT INTO fuchsia_idempotency (key) VALUES ($1)
  ON CONFLICT (key) DO NOTHING`;
const FIND = "SELECT receipt FROM fuchsia_idempotency WHERE key = $1";
const SAVE = "UPDATE fuchsia_idempotency SET receipt = $2 WHERE key = $1";

/**
 * Remembers commands in the table `fuchsia_idempotency`, which `idempotency.sql`
 * creates. Use it with `postgresTransaction()`, on the same database.
 */
export function postgresIdempotency(): IdempotencyStore {
  return {
    async reserve(key, tx) {
      const client = tx as PostgresClient;
      const { rowCount } = await client.query(RESERVE, [key]);
      if (rowCount === 1) {
        return null;
      }
      const { rows } = await client.query(FIND, [key]);
      const [row] = rows as readonly { readonly receipt: CommandReceipt }[];
      if (!row) {
        throw new Error("An idempotency key was deleted while it was in use.");
      }
      return row.receipt;
    },
    async save(key, receipt, tx) {
      await (tx as PostgresClient).query(SAVE, [key, JSON.stringify(receipt)]);
    },
  };
}
