import { page, t, type Id } from "fuchsiajs";
import { canViewTicket } from "../access/can-view-ticket.ts";
import type { TicketState } from "../domain/ticket.ts";
import { NameLookup } from "../ports/name-lookup.ts";
import { MessageView, TicketRow, toMessageViews, toTicketRow } from "../domain/ticket-view.ts";

const customer = { id: "cus_ada", role: "customer" };
const staff = { id: "stf_sam", role: "staff" };
const ticket: TicketState = {
  id: "tkt_1" as Id<"ticket">,
  requesterId: "cus_ada",
  subject: "Cannot log in",
  status: "open",
  messages: [
    {
      authorId: "cus_ada",
      authorName: "Ada",
      body: "Help!",
      sentAt: new Date("2026-01-01T09:00:00Z"),
    },
  ],
};
const closedTicket: TicketState = { ...ticket, status: "closed" };

export const conversation = page({
  access: canViewTicket,
  input: t.object({ ticketId: t.id("ticket"), error: t.optional(t.string()) }),
  data: t.object({
    viewerName: t.string(),
    isStaff: t.boolean(),
    ticket: TicketRow,
    messages: t.array(MessageView),
    error: t.optional(t.string()),
  }),
  errors: {},
  uses: { nameLookup: NameLookup },
  async load({ input, actor, resource, uses, ok }) {
    return ok({
      viewerName: await uses.nameLookup.nameOf(actor.id),
      isStaff: resource.isStaff,
      ticket: toTicketRow(resource.ticket),
      messages: toMessageViews(resource.ticket),
      error: input.error,
    });
  },
  template: "./conversation.html",
  examples: [
    {
      name: "shows the messages",
      actor: customer,
      input: { ticketId: ticket.id },
      given: { nameLookup: { nameOf: "Ada" }, ticketLookup: { findById: ticket } },
      expect: { contains: "Help!" },
    },
    {
      name: "lets staff close the ticket",
      actor: staff,
      input: { ticketId: ticket.id },
      given: { nameLookup: { nameOf: "Sam" }, ticketLookup: { findById: ticket } },
      expect: { contains: "Close ticket" },
    },
    {
      name: "says that a closed ticket takes no replies",
      actor: customer,
      input: { ticketId: ticket.id },
      given: { nameLookup: { nameOf: "Ada" }, ticketLookup: { findById: closedTicket } },
      expect: { contains: "This ticket is closed." },
    },
    {
      name: "explains a reply that came too late",
      actor: customer,
      input: { ticketId: ticket.id, error: "ticketClosed" },
      given: { nameLookup: { nameOf: "Ada" }, ticketLookup: { findById: closedTicket } },
      expect: { contains: "was closed in the meantime" },
    },
    {
      name: "hides tickets of other customers",
      actor: { id: "cus_ben", role: "customer" },
      input: { ticketId: ticket.id },
      given: { ticketLookup: { findById: ticket } },
      expect: { error: "notFound" },
    },
  ],
});
