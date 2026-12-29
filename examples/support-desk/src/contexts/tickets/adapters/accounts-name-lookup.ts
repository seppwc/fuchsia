import { adapter } from "fuchsiajs";
import { Accounts } from "../../accounts/index.ts";
import { NameLookup } from "../ports/name-lookup.ts";

export const accountsNameLookup = adapter(
  NameLookup,
  { uses: { accounts: Accounts.pick("find") } },
  ({ uses }) => ({
    async nameOf(personId) {
      const account = await uses.accounts.find({ accountId: personId });
      return account?.displayName ?? "Someone";
    },
  }),
);
