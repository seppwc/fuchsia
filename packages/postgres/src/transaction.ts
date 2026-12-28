import type { TransactionPort } from "fuchsiajs";
import type { PostgresPool } from "./client";

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * Runs each command, subscriber, and saga step in a transaction. The `tx` that adapters
 * receive is a client of `pool`. Use it for reads too: commands that wait for a second
 * connection from the same pool can wait for each other forever.
 */
export function postgresTransaction(pool: PostgresPool): TransactionPort {
  return {
    async run(fn) {
      const client = await pool.connect();
      let connectionError: Error | undefined;
      try {
        await client.query("BEGIN");
        const result = await fn(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK").catch((rollbackError: unknown) => {
          connectionError = toError(rollbackError);
        });
        throw error;
      } finally {
        client.release(connectionError);
      }
    },
  };
}
