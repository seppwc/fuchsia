import { query, t, type Id } from "fuchsiajs";
import { roles } from "../access/roles.ts";
import { TicketLookup } from "../ports/ticket-lookup.ts";

const ticketId = "tkt_1" as Id<"ticket">;

export const listOpenTickets = query({
  access: roles.any("agent"),
  input: t.object({}),
  output: t.object({
    tickets: t.array(t.object({ ticketId: t.id("ticket"), subject: t.string() })),
  }),
  errors: {},
  uses: { ticketLookup: TicketLookup.pick("listOpen") },
  async run({ uses, ok }) {
    const tickets = await uses.ticketLookup.listOpen();
    return ok({
      tickets: tickets.map(({ id, subject }) => ({ ticketId: id, subject })),
    });
  },
  examples: [
    {
      name: "lists open tickets for agents",
      actor: { id: "agt_1", role: "agent" },
      input: {},
      given: {
        ticketLookup: {
          listOpen: [
            {
              id: ticketId,
              requesterId: "cus_1",
              subject: "Cannot log in",
              status: "open",
            },
          ],
        },
      },
      expect: { output: { tickets: [{ ticketId, subject: "Cannot log in" }] } },
    },
  ],
});
