import { adapter } from "fuchsiajs";
import { Notifier } from "../ports/notifier.ts";

/** Prints what a real app would send by email or chat. */
export const consoleNotifier = adapter(Notifier, {
  async tellStaff(text) {
    console.log(`[to staff] ${text}`);
  },
  async tellCustomer(customerId, text) {
    console.log(`[to ${customerId}] ${text}`);
  },
});
