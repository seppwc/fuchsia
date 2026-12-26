import { adapter } from "fuchsiajs";
import { Notifier } from "../ports/notifier.ts";

/** Prints what a real app would send by email or chat. */
export const consoleNotifier = adapter(Notifier, {
  async tellAgents(text) {
    console.log(`[to agents] ${text}`);
  },
  async tellCustomer(customerId, text) {
    console.log(`[to ${customerId}] ${text}`);
  },
});
