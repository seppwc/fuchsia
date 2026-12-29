import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { app, createCookieSession } from "fuchsiajs";
import { createSampleTickets } from "./contexts/tickets/adapters/sample-tickets.ts";
import { addTicketsIfEmpty } from "./contexts/tickets/adapters/sqlite-tickets.adapter.ts";

addTicketsIfEmpty(createSampleTickets());

const session = createCookieSession({
  // Without a fixed secret, restarting the app signs everyone out.
  secret: process.env.SESSION_SECRET ?? randomBytes(32).toString("hex"),
});

export const supportDesk = app({
  contexts: new URL("./contexts", import.meta.url),
  pages: new URL("./pages", import.meta.url),
  publicDir: fileURLToPath(new URL("../public", import.meta.url)),
  session,
  sessionCommands: { signIn: "accounts.signIn", signOut: "accounts.signOut" },
  errorPage: "error",
  onError: (error, call) => console.error(call.name, error),
});
