import { subscriber } from "fuchsiajs";
import { TicketOpened } from "../../tickets/events.ts";
import { Notifier } from "../ports/notifier.ts";

export const alertStaff = subscriber({
  on: TicketOpened,
  uses: { notifier: Notifier },
  async run({ event, uses }) {
    await uses.notifier.tellStaff(`New ticket: ${event.payload.subject}`);
  },
});
