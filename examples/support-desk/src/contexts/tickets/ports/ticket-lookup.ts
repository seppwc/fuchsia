import { readPort, type Id } from "fuchsiajs";
import type { TicketState } from "../domain/ticket.ts";

export const TicketLookup = readPort<{
  findById(ticketId: Id<"ticket">): Promise<TicketState | null>;
  listOpen(): Promise<readonly TicketState[]>;
}>("TicketLookup");
