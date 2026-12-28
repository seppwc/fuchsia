import type { TransactionPort } from "fuchsiajs";
import type { MongoClient } from "mongodb";

/**
 * Runs each command, subscriber, and saga step in a transaction, which needs a replica
 * set. The `tx` that adapters receive is a `ClientSession`. When two
 * transactions write the same document, MongoDB rolls one back and runs it again.
 */
export function mongoTransaction(client: MongoClient): TransactionPort {
  return {
    run: (fn) =>
      client.withSession((session) =>
        session.withTransaction(() => fn(session)),
      ),
  };
}
