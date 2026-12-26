import { DatabaseSync } from "node:sqlite";

export const database = new DatabaseSync(process.env.DATABASE_FILE ?? "desk.db");

database.exec(`
  CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    requester_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    status TEXT NOT NULL,
    messages TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    version INTEGER NOT NULL
  )
`);
