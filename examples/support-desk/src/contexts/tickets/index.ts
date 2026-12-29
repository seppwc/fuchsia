import { module } from "fuchsiajs";
import { TicketAnswered, TicketOpened } from "./events.ts";

export const Tickets = module("tickets", {
  events: { TicketAnswered, TicketOpened },
});
