import { fileURLToPath } from "node:url";
import { serve } from "fuchsiajs";
import { authenticate } from "./authenticate.ts";
import { consoleAgentNotifier } from "./contexts/notifications/adapters/console-agent-notifier.ts";
import { randomTicketIdGenerator } from "./contexts/tickets/adapters/random-ticket-id-generator.ts";
import {
  sqliteTicketLookup,
  sqliteTicketRepository,
} from "./contexts/tickets/adapters/sqlite-tickets.ts";

const server = await serve({
  contexts: fileURLToPath(new URL("./contexts", import.meta.url)),
  adapters: [
    sqliteTicketRepository,
    sqliteTicketLookup,
    randomTicketIdGenerator,
    consoleAgentNotifier,
  ],
  authenticate,
  port: Number(process.env.PORT ?? 3000),
  onError: (error, call) => console.error(call.name, error),
});

console.log(`Listening on ${server.url}`);
