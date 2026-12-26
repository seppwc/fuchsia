import { writePort } from "fuchsiajs";

export const AgentNotifier = writePort<{
  ticketOpened(ticketId: string, subject: string): Promise<void>;
}>("AgentNotifier");
