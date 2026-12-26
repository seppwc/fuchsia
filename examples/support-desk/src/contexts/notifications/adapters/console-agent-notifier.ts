import { adapter } from "fuchsiajs";
import { AgentNotifier } from "../ports/agent-notifier.ts";

export const consoleAgentNotifier = adapter(AgentNotifier, {
  async ticketOpened(ticketId, subject) {
    console.log(`New ticket ${ticketId}: ${subject}`);
  },
});
