import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createCookieSession, serve } from "fuchsiajs";
import { demoAccountLookup } from "./contexts/accounts/adapters/demo-account-lookup.ts";
import { consoleNotifier } from "./contexts/notifications/adapters/console-notifier.ts";
import { demoNameLookup } from "./contexts/tickets/adapters/demo-name-lookup.ts";
import { randomTicketIdGenerator } from "./contexts/tickets/adapters/random-ticket-id-generator.ts";
import { createSampleTickets } from "./contexts/tickets/adapters/sample-tickets.ts";
import {
  addTicketsIfEmpty,
  sqliteTicketLookup,
  sqliteTicketRepository,
} from "./contexts/tickets/adapters/sqlite-tickets.ts";
import { systemClock } from "./contexts/tickets/adapters/system-clock.ts";

addTicketsIfEmpty(createSampleTickets());

const session = createCookieSession({
  // Without a fixed secret, restarting the app signs everyone out.
  secret: process.env.SESSION_SECRET ?? randomBytes(32).toString("hex"),
  maxAgeSeconds: 60 * 60 * 24,
  secure: process.env.NODE_ENV === "production",
});

const server = await serve({
  contexts: fileURLToPath(new URL("./contexts", import.meta.url)),
  publicDir: fileURLToPath(new URL("../public", import.meta.url)),
  adapters: [
    consoleNotifier,
    demoAccountLookup,
    demoNameLookup,
    randomTicketIdGenerator,
    sqliteTicketLookup,
    sqliteTicketRepository,
    systemClock,
  ],
  session,
  sessionCommands: { signIn: "accounts.signIn", signOut: "accounts.signOut" },
  errorPage: "site.error",
  port: Number(process.env.PORT ?? 3000),
  onError: (error, call) => console.error(call.name, error),
});

console.log(`Open ${server.url}/accounts/sign-in`);
