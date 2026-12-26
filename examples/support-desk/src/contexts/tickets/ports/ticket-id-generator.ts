import { readPort, type Id } from "fuchsiajs";

export const TicketIdGenerator = readPort<{
  next(): Id<"ticket">;
}>("TicketIdGenerator");
