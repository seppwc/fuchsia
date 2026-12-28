CREATE TABLE IF NOT EXISTS fuchsia_sagas (
  saga TEXT NOT NULL,
  id TEXT NOT NULL,
  status TEXT NOT NULL,
  step TEXT,
  state JSONB NOT NULL,
  completed JSONB NOT NULL,
  to_undo JSONB NOT NULL,
  failure JSONB NOT NULL,
  early_events JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (saga, id)
);
