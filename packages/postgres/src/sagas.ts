import type { SagaRecord, SagaStore } from "fuchsiajs/runtime";
import type { PostgresClient } from "./client";

interface SagaRow extends Omit<SagaRecord, "toUndo" | "earlyEvents"> {
  readonly to_undo: SagaRecord["toUndo"];
  readonly early_events: SagaRecord["earlyEvents"];
}

const LOAD = `
  SELECT saga, id, status, step, state, completed, to_undo, failure, early_events
  FROM fuchsia_sagas WHERE saga = $1 AND id = $2
  FOR UPDATE`;

// Waits while another transaction creates the same saga.
const CREATE = `
  INSERT INTO fuchsia_sagas
    (saga, id, status, step, state, completed, to_undo, failure, early_events)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
  ON CONFLICT (saga, id) DO NOTHING`;

const SAVE = `
  UPDATE fuchsia_sagas
  SET status = $3, step = $4, state = $5, completed = $6, to_undo = $7, failure = $8,
    early_events = $9, updated_at = now()
  WHERE saga = $1 AND id = $2`;

function toValues(record: SagaRecord): unknown[] {
  const { saga, id, status, step, state, completed, toUndo, failure, earlyEvents } = record;
  const json = [state, completed, toUndo, failure, earlyEvents].map((part) => JSON.stringify(part));
  return [saga, id, status, step, ...json];
}

function toRecord({ to_undo: toUndo, early_events: earlyEvents, ...row }: SagaRow): SagaRecord {
  return { ...row, toUndo, earlyEvents };
}

/**
 * Stores the progress of sagas in the table `fuchsia_sagas`, which `sagas.sql` creates.
 * Use it with `postgresTransaction()` and `postgresOutbox()`, on the same database.
 */
export function postgresSagas(): SagaStore {
  return {
    async load(saga, id, tx) {
      const { rows } = await (tx as PostgresClient).query(LOAD, [saga, id]);
      const [row] = rows as readonly SagaRow[];
      return row ? toRecord(row) : null;
    },
    async create(record, tx) {
      const { rowCount } = await (tx as PostgresClient).query(CREATE, toValues(record));
      return rowCount === 1;
    },
    async save(record, tx) {
      const { rowCount } = await (tx as PostgresClient).query(SAVE, toValues(record));
      if (rowCount !== 1) {
        throw new Error(`Saga "${record.saga}" "${record.id}" was deleted while it was in use.`);
      }
    },
  };
}
