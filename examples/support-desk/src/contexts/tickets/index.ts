import { contract } from "fuchsiajs";
import { TicketAnswered, TicketOpened } from "./events.ts";

export const Tickets = contract("tickets", {
  events: { TicketAnswered, TicketOpened },
});
