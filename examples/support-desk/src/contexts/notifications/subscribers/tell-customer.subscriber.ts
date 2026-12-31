import { subscriber } from "fuchsiajs";
import { Tickets } from "@/tickets";
import { Notifier } from "../ports/notifier.ts";

export const tellCustomer = subscriber({
  on: Tickets.events.TicketAnswered,
  uses: { notifier: Notifier },
  async run({ event, uses }) {
    const { requesterId, subject } = event.payload;
    await uses.notifier.tellCustomer(requesterId, `New answer: ${subject}`);
  },
  examples: [
    {
      name: "tells the customer who asked",
      event: { ticketId: "tkt_1", requesterId: "ada", subject: "Cannot log in" },
      expect: { calls: { notifier: { tellCustomer: [["ada", "New answer: Cannot log in"]] } } },
    },
  ],
});
