import { command, t, type Id } from "fuchsiajs";
import { roles } from "../../../access/roles.ts";
import { Ticket } from "../domain/ticket.ts";
import { TicketRepository } from "../ports/ticket-repository.ts";

const ticketId = "tkt_1" as Id<"ticket">;
const staff = { id: "stf_sam", role: "staff" };
const ticket = Ticket.rehydrate(
  {
    id: ticketId,
    requesterId: "cus_ada",
    subject: "Cannot log in",
    status: "answered",
    messages: [],
  },
  1,
);

export const closeTicket = command({
  access: roles.any("staff"),
  schema: {
    input: t.object({ ticketId: t.id("ticket") }),
    output: t.object({ status: t.string() }),
    errors: {
      ...Ticket.errors.pick("ticketClosed"),
      ticketNotFound: t.void(),
    },
  },
  uses: { ticketRepository: TicketRepository },
  async run({ input, uses, ok, fail }) {
    const found = await uses.ticketRepository.get(input.ticketId);
    if (!found) return fail.ticketNotFound();

    const result = found.close();
    if (!result.ok) return result;

    await uses.ticketRepository.save(found);
    return ok({ status: found.state.status });
  },
  examples: [
    {
      name: "closes a ticket",
      actor: staff,
      input: { ticketId },
      given: { ticketRepository: { get: ticket } },
      expect: { output: { status: "closed" }, saved: { ...ticket.state, status: "closed" } },
    },
    {
      name: "rejects a ticket that is already closed",
      actor: staff,
      input: { ticketId },
      given: {
        ticketRepository: { get: Ticket.rehydrate({ ...ticket.state, status: "closed" }, 2) },
      },
      expect: { error: "ticketClosed" },
    },
    {
      name: "reports an unknown ticket",
      actor: staff,
      input: { ticketId },
      given: { ticketRepository: { get: null } },
      expect: { error: "ticketNotFound" },
    },
    {
      name: "is limited to staff",
      actor: { id: "cus_ada", role: "customer" },
      input: { ticketId },
      expect: { error: "forbidden" },
    },
  ],
});
