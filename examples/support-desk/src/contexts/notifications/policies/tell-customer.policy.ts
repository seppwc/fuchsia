import { policy } from "fuchsiajs";
import { TicketAnswered } from "../../tickets/events.ts";
import { Notifier } from "../ports/notifier.ts";

export const tellCustomer = policy({
  on: TicketAnswered,
  uses: { notifier: Notifier },
  async run({ event, uses }) {
    const { requesterId, subject } = event.payload;
    await uses.notifier.tellCustomer(requesterId, `New answer: ${subject}`);
  },
});
