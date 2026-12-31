CREATE TABLE IF NOT EXISTS onacea_idempotency (
  key TEXT PRIMARY KEY,
  receipt JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS onacea_idempotency_age ON onacea_idempotency (created_at);
