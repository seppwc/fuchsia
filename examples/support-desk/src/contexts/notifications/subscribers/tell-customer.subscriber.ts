import { subscriber } from "fuchsiajs";
import { TicketAnswered } from "../../tickets/events.ts";
import { Notifier } from "../ports/notifier.ts";

export const tellCustomer = subscriber({
  on: TicketAnswered,
  uses: { notifier: Notifier },
  async run({ event, uses }) {
    const { requesterId, subject } = event.payload;
    await uses.notifier.tellCustomer(requesterId, `New answer: ${subject}`);
  },
});
