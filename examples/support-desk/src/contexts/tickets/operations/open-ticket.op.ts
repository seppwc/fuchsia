import { command, t, type Id } from "fuchsiajs";
import { roles } from "../access/roles.ts";
import { TicketOpened } from "../domain/ticket-events.ts";
import { Ticket } from "../domain/ticket.ts";
import { TicketIdGenerator } from "../ports/ticket-id-generator.ts";
import { TicketRepository } from "../ports/ticket-repository.ts";

const ticketId = "tkt_1" as Id<"ticket">;

export const openTicket = command({
  access: roles.any("customer"),
  input: t.object({ subject: t.string() }),
  output: t.object({ ticketId: t.id("ticket") }),
  errors: {
    ...Ticket.errors.pick("notNew"),
    emptySubject: t.object({}),
  },
  uses: {
    ticketIdGenerator: TicketIdGenerator,
    ticketRepository: TicketRepository.pick("save"),
  },
  async run({ input, actor, uses, ok, fail }) {
    if (input.subject.trim() === "") return fail.emptySubject({});

    const ticket = Ticket.create({
      id: uses.ticketIdGenerator.next(),
      requesterId: actor.id,
      subject: input.subject,
      status: "new",
    });
    const opened = Ticket.open(ticket);
    if (!opened.ok) return opened;

    await uses.ticketRepository.save(opened.value);
    return ok({ ticketId: opened.value.state.id });
  },
  examples: [
    {
      name: "opens a ticket for the customer who asked",
      actor: { id: "cus_1", role: "customer" },
      input: { subject: "Cannot log in" },
      given: { ticketIdGenerator: { next: ticketId } },
      expect: {
        output: { ticketId },
        saved: {
          id: ticketId,
          requesterId: "cus_1",
          subject: "Cannot log in",
          status: "open",
        },
        events: [TicketOpened.create({ ticketId, subject: "Cannot log in" })],
      },
    },
    {
      name: "needs a subject",
      actor: { id: "cus_1", role: "customer" },
      input: { subject: " " },
      expect: { error: "emptySubject" },
    },
  ],
});
