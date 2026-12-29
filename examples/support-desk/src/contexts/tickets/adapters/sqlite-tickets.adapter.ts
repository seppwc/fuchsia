import { adapter } from "fuchsiajs";
import { database } from "../../../database/sqlite.ts";
import { Ticket, type TicketState } from "../domain/ticket.ts";
import { TicketLookup } from "../ports/ticket-lookup.ts";
import { TicketRepository } from "../ports/ticket-repository.ts";

const SELECT = `SELECT id, requester_id AS requesterId, subject, status, messages, version
  FROM tickets`;

const count = database.prepare("SELECT COUNT(*) AS total FROM tickets");
const selectById = database.prepare(`${SELECT} WHERE id = ?`);
const selectByRequester = database.prepare(
  `${SELECT} WHERE requester_id = ? ORDER BY updated_at DESC`,
);
const selectByStatus = database.prepare(`${SELECT} WHERE status = ? ORDER BY updated_at`);
const insert = database.prepare(
  `INSERT INTO tickets (id, requester_id, subject, status, messages, updated_at, version)
   VALUES (?, ?, ?, ?, ?, ?, 1)
   ON CONFLICT (id) DO NOTHING`,
);
const update = database.prepare(
  `UPDATE tickets SET status = ?, messages = ?, updated_at = ?, version = version + 1
   WHERE id = ? AND version = ?`,
);

function toTicket(row: Record<string, unknown>) {
  const messages: unknown = JSON.parse(String(row.messages));
  return Ticket.rehydrate({ ...row, messages }, Number(row.version));
}

/** Returns whether the ticket was saved. It is not if someone else changed it first. */
function saveTicket(state: TicketState, version: number): boolean {
  const { id, requesterId, subject, status } = state;
  const messages = JSON.stringify(state.messages);
  const updatedAt = state.messages.at(-1)?.sentAt.toISOString() ?? "";
  const { changes } =
    version === 0
      ? insert.run(id, requesterId, subject, status, messages, updatedAt)
      : update.run(status, messages, updatedAt, id, version);
  return changes !== 0;
}

/** Fills a new database, so that there is something to see. */
export function addTicketsIfEmpty(tickets: readonly TicketState[]): void {
  if (count.get()?.total !== 0) return;
  for (const ticket of tickets) saveTicket(ticket, 0);
}

export const sqliteTicketRepository = adapter(TicketRepository, {
  async get(id) {
    const row = selectById.get(id);
    return row ? toTicket(row) : null;
  },
  async save({ state, version }) {
    if (!saveTicket(state, version)) return { ok: false, error: "conflict" };
  },
});

export const sqliteTicketLookup = adapter(TicketLookup, {
  async findById(ticketId) {
    const row = selectById.get(ticketId);
    return row ? toTicket(row).state : null;
  },
  async listByRequester(requesterId) {
    return selectByRequester.all(requesterId).map((row) => toTicket(row).state);
  },
  async listByStatus(status) {
    return selectByStatus.all(status).map((row) => toTicket(row).state);
  },
});
