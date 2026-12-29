import { adapter } from "fuchsiajs";
import { demoPeople } from "../../../demo-people.ts";
import { AccountLookup } from "../ports/account-lookup.ts";

export const demoAccountLookup = adapter(AccountLookup, {
  async findById(accountId) {
    return demoPeople.find(({ id }) => id === accountId) ?? null;
  },
});
