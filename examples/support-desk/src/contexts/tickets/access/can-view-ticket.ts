import { guard, t } from "fuchsiajs";
import { TicketLookup } from "../ports/ticket-lookup.ts";
import { roles } from "../../../access/roles.ts";

/** Staff see every ticket. Customers see their own, and cannot tell that others exist. */
export const canViewTicket = guard({
  access: roles.any("customer", "staff"),
  input: t.object({ ticketId: t.id("ticket") }),
  uses: { ticketLookup: TicketLookup.pick("findById") },
  async check({ actor, input, uses, deny }) {
    const ticket = await uses.ticketLookup.findById(input.ticketId);
    const isStaff = actor.role === "staff";
    if (!ticket || (!isStaff && ticket.requesterId !== actor.id)) return deny.notFound();
    return { ticket, isStaff };
  },
});
