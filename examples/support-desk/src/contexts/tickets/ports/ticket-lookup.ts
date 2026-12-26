import { readPort, type Id } from "fuchsiajs";
import type { TicketState, TicketStatus } from "../domain/ticket.ts";

export const TicketLookup = readPort<{
  findById(ticketId: Id<"ticket">): Promise<TicketState | null>;
  /** Most recent first. */
  listByRequester(requesterId: string): Promise<readonly TicketState[]>;
  /** Longest waiting first. */
  listByStatus(status: TicketStatus): Promise<readonly TicketState[]>;
}>("TicketLookup");
