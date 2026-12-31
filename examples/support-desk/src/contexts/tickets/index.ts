import { contract } from "onaceajs";
import { TicketAnswered, TicketOpened } from "./events.ts";

export const Tickets = contract("tickets", {
  events: { TicketAnswered, TicketOpened },
});
