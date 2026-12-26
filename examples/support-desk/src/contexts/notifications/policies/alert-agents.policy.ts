import { policy } from "fuchsiajs";
import { TicketOpened } from "../../tickets/events.ts";
import { AgentNotifier } from "../ports/agent-notifier.ts";

export const alertAgents = policy({
  on: TicketOpened,
  uses: { agentNotifier: AgentNotifier },
  async run({ event, uses }) {
    const { ticketId, subject } = event.payload;
    await uses.agentNotifier.ticketOpened(ticketId, subject);
  },
});
