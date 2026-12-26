import { adapter } from "fuchsiajs";
import { database } from "../../../database/sqlite.ts";
import { Ticket } from "../domain/ticket.ts";
import { TicketLookup } from "../ports/ticket-lookup.ts";
import { TicketRepository } from "../ports/ticket-repository.ts";

const TICKET_COLUMNS = "id, requester_id AS requesterId, subject, status, version";

const selectById = database.prepare(`SELECT ${TICKET_COLUMNS} FROM tickets WHERE id = ?`);
const selectOpen = database.prepare(
  `SELECT ${TICKET_COLUMNS} FROM tickets WHERE status = 'open' ORDER BY rowid`,
);
const insert = database.prepare(
  `INSERT INTO tickets (id, requester_id, subject, status, version)
   VALUES (?, ?, ?, ?, 1)
   ON CONFLICT (id) DO NOTHING`,
);
const update = database.prepare(
  `UPDATE tickets SET requester_id = ?, subject = ?, status = ?, version = version + 1
   WHERE id = ? AND version = ?`,
);

function toTicket(row: Record<string, unknown>) {
  return Ticket.rehydrate(row, Number(row.version));
}

export const sqliteTicketRepository = adapter(TicketRepository, {
  async get(id) {
    const row = selectById.get(id);
    return row ? toTicket(row) : null;
  },
  async save({ state, version }) {
    const { id, requesterId, subject, status } = state;
    const { changes } =
      version === 0
        ? insert.run(id, requesterId, subject, status)
        : update.run(requesterId, subject, status, id, version);
    if (changes === 0) return { ok: false, error: "conflict" };
  },
});

export const sqliteTicketLookup = adapter(TicketLookup, {
  async findById(ticketId) {
    const row = selectById.get(ticketId);
    return row ? toTicket(row).state : null;
  },
  async listOpen() {
    return selectOpen.all().map((row) => toTicket(row).state);
  },
});
