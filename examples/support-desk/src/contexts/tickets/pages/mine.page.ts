import { page, t, type Id } from "fuchsiajs";
import { roles } from "../../../access/roles.ts";
import type { TicketState } from "../domain/ticket.ts";
import { NameLookup } from "../ports/name-lookup.ts";
import { TicketLookup } from "../ports/ticket-lookup.ts";
import { TicketRow, toTicketRow } from "../domain/ticket-view.ts";

const customer = { id: "cus_ada", role: "customer" };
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

export const mine = page({
  access: roles.any("customer"),
  input: t.object({ error: t.optional(t.string()) }),
  data: t.object({
    viewerName: t.string(),
    tickets: t.array(TicketRow),
    error: t.optional(t.string()),
  }),
  errors: {},
  uses: {
    nameLookup: NameLookup,
    ticketLookup: TicketLookup.pick("listByRequester"),
  },
  async load({ input, actor, uses, ok }) {
    const tickets = await uses.ticketLookup.listByRequester(actor.id);
    return ok({
      viewerName: await uses.nameLookup.nameOf(actor.id),
      tickets: tickets.map(toTicketRow),
      error: input.error,
    });
  },
  template: "./mine.html",
  examples: [
    {
      name: "lists the customer's tickets",
      actor: customer,
      input: {},
      given: { nameLookup: { nameOf: "Ada" }, ticketLookup: { listByRequester: [ticket] } },
      expect: { contains: "Cannot log in" },
    },
    {
      name: "explains an empty list",
      actor: customer,
      input: {},
      given: { nameLookup: { nameOf: "Ada" }, ticketLookup: { listByRequester: [] } },
      expect: { contains: "You have no tickets yet." },
    },
    {
      name: "explains what was missing",
      actor: customer,
      input: { error: "emptySubject" },
      given: { nameLookup: { nameOf: "Ada" }, ticketLookup: { listByRequester: [] } },
      expect: { contains: "Write a subject" },
    },
    {
      name: "is for customers",
      actor: { id: "stf_sam", role: "staff" },
      input: {},
      expect: { error: "forbidden" },
    },
  ],
});
