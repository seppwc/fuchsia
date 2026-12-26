import { adapter } from "fuchsiajs";
import { demoPeople } from "../../../demo-people.ts";
import { AccountLookup } from "../ports/account-lookup.ts";

export const demoAccountLookup = adapter(AccountLookup, {
  async findById(accountId) {
    const person = demoPeople.find(({ id }) => id === accountId);
    return person ? { id: person.id, role: person.role } : null;
  },
});
