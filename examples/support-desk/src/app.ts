import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { app, createCookieSession } from "fuchsiajs";
import { demoAccountLookup } from "./contexts/accounts/adapters/demo-account-lookup.ts";
import { consoleNotifier } from "./contexts/notifications/adapters/console-notifier.ts";
import { accountsNameLookup } from "./contexts/tickets/adapters/accounts-name-lookup.ts";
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
});

export const supportDesk = app({
  contexts: new URL("./contexts", import.meta.url),
  pages: new URL("./pages", import.meta.url),
  publicDir: fileURLToPath(new URL("../public", import.meta.url)),
  adapters: [
    accountsNameLookup,
    consoleNotifier,
    demoAccountLookup,
    randomTicketIdGenerator,
    sqliteTicketLookup,
    sqliteTicketRepository,
    systemClock,
  ],
  session,
  sessionCommands: { signIn: "accounts.signIn", signOut: "accounts.signOut" },
  errorPage: "error",
  onError: (error, call) => console.error(call.name, error),
});
