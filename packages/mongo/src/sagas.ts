import type { SagaRecord, SagaStore } from "fuchsiajs/runtime";
import type { ClientSession, Db } from "mongodb";

interface SagaKey {
  readonly saga: string;
  readonly id: string;
}

interface SagaFields extends Pick<
  SagaRecord,
  "status" | "step" | "completed" | "toUndo"
> {
  /** JSON, like `failure` and `earlyEvents`, because field names can have a meaning in MongoDB. */
  readonly state: string;
  readonly failure: string;
  readonly earlyEvents: string;
}

interface SagaDocument extends SagaFields {
  readonly _id: SagaKey;
  readonly timesLoaded: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

function toFields(record: SagaRecord): SagaFields {
  const { status, step, completed, toUndo, state, failure, earlyEvents } =
    record;
  return {
    status,
    step,
    completed,
    toUndo,
    state: JSON.stringify(state),
    failure: JSON.stringify(failure),
    earlyEvents: JSON.stringify(earlyEvents),
  };
}

function toRecord({
  _id,
  status,
  step,
  completed,
  toUndo,
  ...json
}: SagaDocument): SagaRecord {
  return {
    saga: _id.saga,
    id: _id.id,
    status,
    step,
    completed,
    toUndo,
    state: JSON.parse(json.state) as unknown,
    failure: JSON.parse(json.failure) as SagaRecord["failure"],
    earlyEvents: JSON.parse(json.earlyEvents) as SagaRecord["earlyEvents"],
  };
}

/**
 * Stores the progress of sagas in the collection `fuchsia_sagas`. Use it with
 * `mongoTransaction()` and `mongoOutbox()`, on the same database.
 */
export function mongoSagas(database: Db): SagaStore {
  const sagas = database.collection<SagaDocument>("fuchsia_sagas");
  return {
    async load(saga, id, tx) {
      // Reading does not lock a document, but changing it does.
      const document = await sagas.findOneAndUpdate(
        { _id: { saga, id } },
        { $inc: { timesLoaded: 1 } },
        { session: tx as ClientSession },
      );
      return document ? toRecord(document) : null;
    },
    async create(record, tx) {
      const now = new Date();
      const { upsertedCount } = await sagas.updateOne(
        { _id: { saga: record.saga, id: record.id } },
        {
          $setOnInsert: {
            ...toFields(record),
            timesLoaded: 0,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true, session: tx as ClientSession },
      );
      return upsertedCount === 1;
    },
    async save(record, tx) {
      const { matchedCount } = await sagas.updateOne(
        { _id: { saga: record.saga, id: record.id } },
        { $set: { ...toFields(record), updatedAt: new Date() } },
        { session: tx as ClientSession },
      );
      if (matchedCount !== 1) {
        throw new Error(
          `Saga "${record.saga}" "${record.id}" was deleted while it was in use.`,
        );
      }
    },
  };
}
