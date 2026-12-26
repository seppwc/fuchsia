import { command, t, type Id } from "fuchsiajs";
import { roles } from "../access/roles.ts";
import { Ticket } from "../domain/ticket.ts";
import { TicketRepository } from "../ports/ticket-repository.ts";

const ticketId = "tkt_1" as Id<"ticket">;
const agent = { id: "agt_sam", role: "agent" };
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
  access: roles.any("agent"),
  input: t.object({ ticketId: t.id("ticket") }),
  output: t.object({ status: t.string() }),
  errors: {
    ...Ticket.errors.pick("ticketClosed"),
    ticketNotFound: t.object({}),
  },
  uses: { ticketRepository: TicketRepository },
  async run({ input, uses, ok, fail }) {
    const found = await uses.ticketRepository.get(input.ticketId);
    if (!found) return fail.ticketNotFound({});

    const closed = Ticket.close(found);
    if (!closed.ok) return closed;

    await uses.ticketRepository.save(closed.value);
    return ok({ status: closed.value.state.status });
  },
  examples: [
    {
      name: "closes a ticket",
      actor: agent,
      input: { ticketId },
      given: { ticketRepository: { get: ticket } },
      expect: { output: { status: "closed" }, saved: { ...ticket.state, status: "closed" } },
    },
    {
      name: "rejects a ticket that is already closed",
      actor: agent,
      input: { ticketId },
      given: {
        ticketRepository: { get: Ticket.rehydrate({ ...ticket.state, status: "closed" }, 2) },
      },
      expect: { error: "ticketClosed" },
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
      actor: { id: "cus_ada", role: "customer" },
      input: { ticketId },
      expect: { error: "forbidden" },
    },
  ],
});
