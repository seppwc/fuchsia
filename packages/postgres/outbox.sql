CREATE TABLE IF NOT EXISTS fuchsia_outbox (
  id TEXT PRIMARY KEY,
  position BIGINT GENERATED ALWAYS AS IDENTITY,
  subscriber TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  request_id TEXT NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT,
  abandoned_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS fuchsia_outbox_due
  ON fuchsia_outbox (available_at, position)
  WHERE abandoned_at IS NULL;
