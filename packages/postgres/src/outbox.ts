import type { ClaimedDelivery, OutboxStore } from "fuchsiajs/runtime";
import type { PostgresClient, PostgresPool } from "./client";

interface OutboxRow {
  readonly id: string;
  readonly subscriber: string;
  readonly event_type: string;
  readonly payload: unknown;
  readonly request_id: string;
  readonly attempt: number;
}

const ADD = `
  INSERT INTO fuchsia_outbox (id, subscriber, event_type, payload, request_id, available_at)
  VALUES ($1, $2, $3, $4, $5, now() + $6 * interval '1 millisecond')`;

// SKIP LOCKED lets relays that claim at the same moment take different rows.
const CLAIM = `
  UPDATE fuchsia_outbox
  SET attempt = attempt + 1, available_at = now() + $1 * interval '1 millisecond'
  WHERE id = (
    SELECT id FROM fuchsia_outbox
    WHERE abandoned_at IS NULL AND available_at <= now()
    ORDER BY available_at, position
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  )
  RETURNING id, subscriber, event_type, payload, request_id, attempt`;

const COMPLETE = `
  DELETE FROM fuchsia_outbox
  WHERE id = $1 AND attempt = $2 AND abandoned_at IS NULL`;

const RETRY = `
  UPDATE fuchsia_outbox
  SET available_at = now() + $3 * interval '1 millisecond', last_error = $4
  WHERE id = $1 AND attempt = $2 AND abandoned_at IS NULL`;

const ABANDON = `
  UPDATE fuchsia_outbox
  SET abandoned_at = now(), last_error = $3
  WHERE id = $1 AND attempt = $2 AND abandoned_at IS NULL`;

function toDelivery(row: OutboxRow): ClaimedDelivery {
  return {
    id: row.id,
    subscriber: row.subscriber,
    event: { type: row.event_type, payload: row.payload },
    requestId: row.request_id,
    attempt: row.attempt,
  };
}

/**
 * Stores events in the table `fuchsia_outbox`, which `outbox.sql` creates. Use it
 * with `postgresTransaction()`, on the same database.
 */
export function postgresOutbox(pool: PostgresPool): OutboxStore {
  return {
    async add(deliveries, tx) {
      const client = tx as PostgresClient;
      for (const { id, subscriber, event, requestId, delayMs = 0 } of deliveries) {
        const payload = JSON.stringify(event.payload);
        await client.query(ADD, [id, subscriber, event.type, payload, requestId, delayMs]);
      }
    },
    async claim(leaseMs) {
      const { rows } = await pool.query(CLAIM, [leaseMs]);
      const [row] = rows as readonly OutboxRow[];
      return row ? toDelivery(row) : null;
    },
    async complete({ id, attempt }, tx) {
      const { rowCount } = await (tx as PostgresClient).query(COMPLETE, [id, attempt]);
      return rowCount === 1;
    },
    async retry({ id, attempt }, delayMs, reason) {
      await pool.query(RETRY, [id, attempt, delayMs, reason]);
    },
    async abandon({ id, attempt }, reason) {
      await pool.query(ABANDON, [id, attempt, reason]);
    },
  };
}
