import { event, t } from "fuchsiajs";

export const TicketOpened = event(
  "TicketOpened",
  t.object({ ticketId: t.id("ticket"), subject: t.string() }),
);

export const TicketClosed = event(
  "TicketClosed",
  t.object({ ticketId: t.id("ticket") }),
);
