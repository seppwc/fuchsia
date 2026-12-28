import { page, t, type Id } from "fuchsiajs";
import { roles } from "../../../access/roles.ts";
import type { TicketState } from "../domain/ticket.ts";
import { NameLookup } from "../ports/name-lookup.ts";
import { TicketLookup } from "../ports/ticket-lookup.ts";
import { TicketRow, toTicketRow } from "../domain/ticket-view.ts";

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

export const queue = page({
  access: roles.any("staff"),
  input: t.object({}),
  data: t.object({
    viewerName: t.string(),
    open: t.array(TicketRow),
    answered: t.array(TicketRow),
    closed: t.array(TicketRow),
  }),
  errors: {},
  uses: {
    nameLookup: NameLookup,
    ticketLookup: TicketLookup.pick("listByStatus"),
  },
  async load({ actor, uses, ok }) {
    const open = await uses.ticketLookup.listByStatus("open");
    const answered = await uses.ticketLookup.listByStatus("answered");
    const closed = await uses.ticketLookup.listByStatus("closed");
    return ok({
      viewerName: await uses.nameLookup.nameOf(actor.id),
      open: open.map(toTicketRow),
      answered: answered.map(toTicketRow),
      closed: closed.map(toTicketRow),
    });
  },
  template: "./queue.html",
  examples: [
    {
      name: "lists the tickets that need a reply",
      actor: staff,
      input: {},
      given: {
        nameLookup: { nameOf: "Sam" },
        ticketLookup: { listByStatus: async (status) => (status === "open" ? [ticket] : []) },
      },
      expect: { contains: "Cannot log in" },
    },
    {
      name: "says when there is nothing to do",
      actor: staff,
      input: {},
      given: { nameLookup: { nameOf: "Sam" }, ticketLookup: { listByStatus: [] } },
      expect: { contains: "Nobody is waiting." },
    },
    {
      name: "is for staff",
      actor: { id: "cus_ada", role: "customer" },
      input: {},
      expect: { error: "forbidden" },
    },
  ],
});
