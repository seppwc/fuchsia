import { DatabaseSync } from "node:sqlite";

export const database = new DatabaseSync(process.env.DATABASE_FILE ?? "support-desk.db");

database.exec(`
  CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    requester_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    status TEXT NOT NULL,
    version INTEGER NOT NULL
  )
`);
