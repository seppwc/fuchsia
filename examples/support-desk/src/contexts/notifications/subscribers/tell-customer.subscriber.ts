import { subscriber } from "fuchsiajs";
import { Tickets } from "../../tickets/index.ts";
import { Notifier } from "../ports/notifier.ts";

export const tellCustomer = subscriber({
  on: Tickets.events.TicketAnswered,
  uses: { notifier: Notifier },
  async run({ event, uses }) {
    const { requesterId, subject } = event.payload;
    await uses.notifier.tellCustomer(requesterId, `New answer: ${subject}`);
  },
});
