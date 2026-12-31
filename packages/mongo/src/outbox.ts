import type { ClaimedDelivery, OutboxStore } from "fuchsiajs/runtime";
import type { ClientSession, Db } from "mongodb";

interface OutboxDocument {
  readonly _id: string;
  /** Orders deliveries that were added together. */
  readonly position: number;
  readonly subscriber: string;
  readonly eventType: string;
  /** JSON, because field names in an event can have a meaning in MongoDB. */
  readonly payload: string;
  readonly requestId: string;
  readonly attempt: number;
  readonly availableAt: Date;
  readonly lastError: string | null;
  readonly abandonedAt: Date | null;
}

/** Uses the clock of the database, because the clocks of relays can differ. */
function afterDelay(delayMs: number) {
  return { $add: ["$$NOW", delayMs] };
}

function claimOf({ id, attempt }: ClaimedDelivery) {
  return { _id: id, attempt, abandonedAt: null };
}

function toDelivery(document: OutboxDocument): ClaimedDelivery {
  return {
    id: document._id,
    subscriber: document.subscriber,
    event: {
      type: document.eventType,
      payload: JSON.parse(document.payload) as unknown,
    },
    requestId: document.requestId,
    attempt: document.attempt,
  };
}

/**
 * Stores events in the collection `fuchsia_outbox`. Use it with `mongoTransaction()`,
 * on the same database.
 */
export function mongoOutbox(database: Db): OutboxStore {
  const outbox = database.collection<OutboxDocument>("fuchsia_outbox");
  return {
    async add(deliveries, tx) {
      const upserts = deliveries.map(
        ({ id, subscriber, event, requestId, delayMs = 0 }, position) => {
          const document: Omit<OutboxDocument, "availableAt"> = {
            _id: id,
            position,
            subscriber,
            eventType: event.type,
            payload: JSON.stringify(event.payload),
            requestId,
            attempt: 0,
            lastError: null,
            abandonedAt: null,
          };
          // Only an update can read the clock of the database.
          const update = [
            {
              $replaceWith: {
                $mergeObjects: [
                  { $literal: document },
                  { availableAt: afterDelay(delayMs) },
                ],
              },
            },
          ];
          return { updateOne: { filter: { _id: id }, update, upsert: true } };
        },
      );
      await outbox.bulkWrite(upserts, { session: tx as ClientSession });
    },
    async claim(leaseMs) {
      const claimed = await outbox.findOneAndUpdate(
        { abandonedAt: null, $expr: { $lte: ["$availableAt", "$$NOW"] } },
        [
          {
            $set: {
              attempt: { $add: ["$attempt", 1] },
              availableAt: afterDelay(leaseMs),
            },
          },
        ],
        { sort: { availableAt: 1, position: 1 }, returnDocument: "after" },
      );
      return claimed ? toDelivery(claimed) : null;
    },
    async complete(delivery, tx) {
      const { deletedCount } = await outbox.deleteOne(claimOf(delivery), {
        session: tx as ClientSession,
      });
      return deletedCount === 1;
    },
    async retry(delivery, delayMs, reason) {
      await outbox.updateOne(claimOf(delivery), [
        {
          $set: {
            availableAt: afterDelay(delayMs),
            lastError: { $literal: reason },
          },
        },
      ]);
    },
    async abandon(delivery, reason) {
      await outbox.updateOne(claimOf(delivery), {
        $set: { lastError: reason },
        $currentDate: { abandonedAt: true },
      });
    },
  };
}
