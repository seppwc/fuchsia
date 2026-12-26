import { policy } from "fuchsiajs";
import { TicketOpened } from "../../tickets/events.ts";
import { Notifier } from "../ports/notifier.ts";

export const alertAgents = policy({
  on: TicketOpened,
  uses: { notifier: Notifier },
  async run({ event, uses }) {
    await uses.notifier.tellAgents(`New ticket: ${event.payload.subject}`);
  },
});
