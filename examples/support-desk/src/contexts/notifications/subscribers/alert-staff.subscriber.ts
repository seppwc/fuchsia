import { subscriber } from "fuchsiajs";
import { Tickets } from "../../tickets/index.ts";
import { Notifier } from "../ports/notifier.ts";

export const alertStaff = subscriber({
  on: Tickets.events.TicketOpened,
  uses: { notifier: Notifier },
  async run({ event, uses }) {
    await uses.notifier.tellStaff(`New ticket: ${event.payload.subject}`);
  },
});
