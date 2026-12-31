import { t, type Infer } from "fuchsiajs";
import type { Message, TicketState, TicketStatus } from "@/tickets/domain/ticket.ts";

const STATUS_LABELS: Readonly<Record<TicketStatus, string>> = {
  open: "Waiting for support",
  answered: "Answered",
  closed: "Closed",
};
const TIME_FORMAT = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
  timeZoneName: "short",
});

export const TicketRow = t.object({
  id: t.id("ticket"),
  subject: t.string(),
  status: t.string(),
  statusLabel: t.string(),
  lastAuthor: t.string(),
  lastMessage: t.string(),
  lastSentAt: t.string(),
});

export const MessageView = t.object({
  authorName: t.string(),
  side: t.enum(["customer", "staff"]),
  body: t.string(),
  sentAt: t.string(),
});

export function toTicketRow(ticket: TicketState): Infer<typeof TicketRow> {
  const last = ticket.messages.at(-1);
  return {
    id: ticket.id,
    subject: ticket.subject,
    status: ticket.status,
    statusLabel: STATUS_LABELS[ticket.status],
    lastAuthor: last?.authorName ?? "",
    lastMessage: last?.body ?? "",
    lastSentAt: last ? TIME_FORMAT.format(last.sentAt) : "",
  };
}

export function toMessageViews(ticket: TicketState): Infer<typeof MessageView>[] {
  return ticket.messages.map(({ authorId, authorName, body, sentAt }: Message) => ({
    authorName,
    side: authorId === ticket.requesterId ? "customer" : "staff",
    body,
    sentAt: TIME_FORMAT.format(sentAt),
  }));
}
