import { guard, t } from "fuchsiajs";
import { TicketLookup } from "../ports/ticket-lookup.ts";
import { roles } from "./roles.ts";

export const canViewTicket = guard({
  access: roles.any("customer", "agent"),
  input: t.object({ ticketId: t.id("ticket") }),
  uses: { ticketLookup: TicketLookup.pick("findById") },
  async check({ actor, input, uses, deny }) {
    const ticket = await uses.ticketLookup.findById(input.ticketId);
    if (!ticket) return deny.notFound();
    if (actor.role !== "agent" && ticket.requesterId !== actor.id) {
      return deny.notFound();
    }
    return ticket;
  },
});
