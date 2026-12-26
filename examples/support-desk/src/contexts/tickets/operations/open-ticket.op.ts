import { command, t, type Id } from "fuchsiajs";
import { roles } from "../access/roles.ts";
import { TicketOpened } from "../domain/ticket-events.ts";
import { Ticket } from "../domain/ticket.ts";
import { Clock } from "../ports/clock.ts";
import { NameLookup } from "../ports/name-lookup.ts";
import { TicketIdGenerator } from "../ports/ticket-id-generator.ts";
import { TicketRepository } from "../ports/ticket-repository.ts";

const ticketId = "tkt_1" as Id<"ticket">;
const customer = { id: "cus_ada", role: "customer" };
const sentAt = new Date("2026-01-01T09:00:00Z");
const given = {
  clock: { now: sentAt },
  nameLookup: { nameOf: "Ada" },
  ticketIdGenerator: { next: ticketId },
};

export const openTicket = command({
  access: roles.any("customer"),
  input: t.object({ subject: t.string().max(120), body: t.string().max(5000) }),
  output: t.object({ ticketId: t.id("ticket") }),
  errors: Ticket.errors.pick("notNew", "emptySubject", "emptyMessage"),
  uses: {
    clock: Clock,
    nameLookup: NameLookup,
    ticketIdGenerator: TicketIdGenerator,
    ticketRepository: TicketRepository.pick("save"),
  },
  async run({ input, actor, uses, ok }) {
    const ticket = Ticket.create({
      id: uses.ticketIdGenerator.next(),
      requesterId: actor.id,
      subject: input.subject,
      status: "new",
      messages: [],
    });
    const opened = Ticket.open(ticket, {
      authorId: actor.id,
      authorName: await uses.nameLookup.nameOf(actor.id),
      body: input.body,
      sentAt: uses.clock.now(),
    });
    if (!opened.ok) return opened;

    await uses.ticketRepository.save(opened.value);
    return ok({ ticketId: opened.value.state.id });
  },
  examples: [
    {
      name: "opens a ticket for the customer who asked",
      actor: customer,
      input: { subject: "Cannot log in", body: "It says my password is wrong." },
      given,
      expect: {
        output: { ticketId },
        saved: {
          id: ticketId,
          requesterId: "cus_ada",
          subject: "Cannot log in",
          status: "open",
          messages: [
            {
              authorId: "cus_ada",
              authorName: "Ada",
              body: "It says my password is wrong.",
              sentAt,
            },
          ],
        },
        events: [TicketOpened.create({ ticketId, subject: "Cannot log in" })],
      },
    },
    {
      name: "needs a subject",
      actor: customer,
      input: { subject: " ", body: "Help!" },
      given,
      expect: { error: "emptySubject" },
    },
    {
      name: "needs a message",
      actor: customer,
      input: { subject: "Cannot log in", body: " " },
      given,
      expect: { error: "emptyMessage" },
    },
  ],
});
