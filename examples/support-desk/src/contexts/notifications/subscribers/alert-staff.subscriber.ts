import { subscriber } from "fuchsiajs";
import { Tickets } from "@/tickets";
import { Notifier } from "../ports/notifier.ts";

export const alertStaff = subscriber({
  on: Tickets.events.TicketOpened,
  uses: { notifier: Notifier },
  async run({ event, uses }) {
    await uses.notifier.tellStaff(`New ticket: ${event.payload.subject}`);
  },
  examples: [
    {
      name: "names the subject",
      event: { ticketId: "tkt_1", subject: "Cannot log in" },
      expect: { calls: { notifier: { tellStaff: [["New ticket: Cannot log in"]] } } },
    },
  ],
});
