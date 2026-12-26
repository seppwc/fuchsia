import { command, t, type Id } from "fuchsiajs";
import { roles } from "../access/roles.ts";
import { TicketClosed } from "../domain/ticket-events.ts";
import { Ticket } from "../domain/ticket.ts";
import { TicketRepository } from "../ports/ticket-repository.ts";

const ticketId = "tkt_1" as Id<"ticket">;
const agent = { id: "agt_1", role: "agent" };
const openTicket = Ticket.rehydrate(
  { id: ticketId, requesterId: "cus_1", subject: "Cannot log in", status: "open" },
  1,
);

export const closeTicket = command({
  access: roles.any("agent"),
  input: t.object({ ticketId: t.id("ticket") }),
  output: t.object({ status: t.string() }),
  errors: {
    ...Ticket.errors.pick("notOpen"),
    ticketNotFound: t.object({}),
  },
  uses: { ticketRepository: TicketRepository },
  async run({ input, uses, ok, fail }) {
    const ticket = await uses.ticketRepository.get(input.ticketId);
    if (!ticket) return fail.ticketNotFound({});

    const closed = Ticket.close(ticket);
    if (!closed.ok) return closed;

    await uses.ticketRepository.save(closed.value);
    return ok({ status: closed.value.state.status });
  },
  examples: [
    {
      name: "closes an open ticket",
      actor: agent,
      input: { ticketId },
      given: { ticketRepository: { get: openTicket } },
      expect: {
        output: { status: "closed" },
        saved: { ...openTicket.state, status: "closed" },
        events: [TicketClosed.create({ ticketId })],
      },
    },
    {
      name: "rejects a ticket that is already closed",
      actor: agent,
      input: { ticketId },
      given: {
        ticketRepository: {
          get: Ticket.rehydrate({ ...openTicket.state, status: "closed" }, 2),
        },
      },
      expect: { error: "notOpen", data: { ticketId } },
    },
    {
      name: "reports an unknown ticket",
      actor: agent,
      input: { ticketId },
      given: { ticketRepository: { get: null } },
      expect: { error: "ticketNotFound" },
    },
    {
      name: "is limited to agents",
      actor: { id: "cus_1", role: "customer" },
      input: { ticketId },
      expect: { error: "forbidden" },
    },
  ],
});
