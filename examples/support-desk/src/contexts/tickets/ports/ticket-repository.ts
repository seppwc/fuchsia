import { repository } from "fuchsiajs";
import { Ticket } from "../domain/ticket.ts";

export const TicketRepository = repository(Ticket);
