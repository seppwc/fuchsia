import { query, t, type Id } from "fuchsiajs";
import { canViewTicket } from "../access/can-view-ticket.ts";
import type { TicketState } from "../domain/ticket.ts";

const ticketId = "tkt_1" as Id<"ticket">;
const ticket: TicketState = {
  id: ticketId,
  requesterId: "cus_1",
  subject: "Cannot log in",
  status: "open",
};

export const getTicket = query({
  access: canViewTicket,
  input: t.object({ ticketId: t.id("ticket") }),
  output: t.object({ subject: t.string(), status: t.string() }),
  errors: {},
  uses: {},
  run: ({ resource, ok }) =>
    ok({ subject: resource.subject, status: resource.status }),
  examples: [
    {
      name: "shows customers their own ticket",
      actor: { id: "cus_1", role: "customer" },
      input: { ticketId },
      given: { ticketLookup: { findById: ticket } },
      expect: { output: { subject: "Cannot log in", status: "open" } },
    },
    {
      name: "hides tickets of other customers",
      actor: { id: "cus_2", role: "customer" },
      input: { ticketId },
      given: { ticketLookup: { findById: ticket } },
      expect: { error: "notFound" },
    },
  ],
});
