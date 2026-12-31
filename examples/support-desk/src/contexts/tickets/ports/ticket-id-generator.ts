import { readPort, type Id } from "onaceajs";

export const TicketIdGenerator = readPort<{
  next(): Id<"ticket">;
}>("TicketIdGenerator");
