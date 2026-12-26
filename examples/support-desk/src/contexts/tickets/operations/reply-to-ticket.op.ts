import { command, t, type Id } from "fuchsiajs";
import { canViewTicket } from "../access/can-view-ticket.ts";
import { TicketAnswered } from "../domain/ticket-events.ts";
import { Ticket } from "../domain/ticket.ts";
import { Clock } from "../ports/clock.ts";
import { NameLookup } from "../ports/name-lookup.ts";
import { TicketRepository } from "../ports/ticket-repository.ts";

const ticketId = "tkt_1" as Id<"ticket">;
const sentAt = new Date("2026-01-01T09:00:00Z");
const ticket = Ticket.rehydrate(
  {
    id: ticketId,
    requesterId: "cus_ada",
    subject: "Cannot log in",
    status: "open",
    messages: [{ authorId: "cus_ada", authorName: "Ada", body: "Help!", sentAt }],
  },
  1,
);
const closedTicket = Ticket.rehydrate({ ...ticket.state, status: "closed" }, 2);

export const replyToTicket = command({
  access: canViewTicket,
  input: t.object({ ticketId: t.id("ticket"), body: t.string().max(5000) }),
  output: t.object({ status: t.string() }),
  errors: {
    ...Ticket.errors.pick("emptyMessage", "ticketClosed"),
    ticketNotFound: t.object({}),
  },
  uses: { clock: Clock, nameLookup: NameLookup, ticketRepository: TicketRepository },
  async run({ input, actor, uses, ok, fail }) {
    const found = await uses.ticketRepository.get(input.ticketId);
    if (!found) return fail.ticketNotFound({});

    const replied = Ticket.reply(found, {
      authorId: actor.id,
      authorName: await uses.nameLookup.nameOf(actor.id),
      body: input.body,
      sentAt: uses.clock.now(),
    });
    if (!replied.ok) return replied;

    await uses.ticketRepository.save(replied.value);
    return ok({ status: replied.value.state.status });
  },
  examples: [
    {
      name: "answers the customer when an agent replies",
      actor: { id: "agt_sam", role: "agent" },
      input: { ticketId, body: "Try again now." },
      given: {
        clock: { now: sentAt },
        nameLookup: { nameOf: "Sam" },
        ticketLookup: { findById: ticket.state },
        ticketRepository: { get: ticket },
      },
      expect: {
        output: { status: "answered" },
        saved: {
          ...ticket.state,
          status: "answered",
          messages: [
            ...ticket.state.messages,
            { authorId: "agt_sam", authorName: "Sam", body: "Try again now.", sentAt },
          ],
        },
        events: [
          TicketAnswered.create({ ticketId, requesterId: "cus_ada", subject: "Cannot log in" }),
        ],
      },
    },
    {
      name: "waits for an agent again when the customer replies",
      actor: { id: "cus_ada", role: "customer" },
      input: { ticketId, body: "Still broken." },
      given: {
        clock: { now: sentAt },
        nameLookup: { nameOf: "Ada" },
        ticketLookup: { findById: ticket.state },
        ticketRepository: { get: Ticket.rehydrate({ ...ticket.state, status: "answered" }, 2) },
      },
      expect: {
        output: { status: "open" },
        saved: {
          ...ticket.state,
          status: "open",
          messages: [
            ...ticket.state.messages,
            { authorId: "cus_ada", authorName: "Ada", body: "Still broken.", sentAt },
          ],
        },
      },
    },
    {
      name: "rejects a reply to a closed ticket",
      actor: { id: "cus_ada", role: "customer" },
      input: { ticketId, body: "One more thing" },
      given: {
        clock: { now: sentAt },
        nameLookup: { nameOf: "Ada" },
        ticketLookup: { findById: closedTicket.state },
        ticketRepository: { get: closedTicket },
      },
      expect: { error: "ticketClosed" },
    },
    {
      name: "needs a message",
      actor: { id: "cus_ada", role: "customer" },
      input: { ticketId, body: " " },
      given: {
        clock: { now: sentAt },
        nameLookup: { nameOf: "Ada" },
        ticketLookup: { findById: ticket.state },
        ticketRepository: { get: ticket },
      },
      expect: { error: "emptyMessage" },
    },
    {
      name: "hides tickets of other customers",
      actor: { id: "cus_ben", role: "customer" },
      input: { ticketId, body: "Hello?" },
      given: { ticketLookup: { findById: ticket.state } },
      expect: { error: "notFound" },
    },
    {
      name: "reports a ticket that is gone",
      actor: { id: "agt_sam", role: "agent" },
      input: { ticketId, body: "Try again now." },
      given: { ticketLookup: { findById: ticket.state }, ticketRepository: { get: null } },
      expect: { error: "ticketNotFound" },
    },
  ],
});
