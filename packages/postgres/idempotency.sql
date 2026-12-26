CREATE TABLE IF NOT EXISTS fuchsia_idempotency (
  key TEXT PRIMARY KEY,
  receipt JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS fuchsia_idempotency_age ON fuchsia_idempotency (created_at);
