import { query } from "fuchsiajs";
import { findAccountSchema } from "../schemas.ts";
import { AccountLookup } from "../ports/account-lookup.ts";

export const findAccount = query({
  schema: findAccountSchema,
  access: "internal",
  uses: { accountLookup: AccountLookup },
  async run({ input, uses, ok }) {
    const account = await uses.accountLookup.findById(input.accountId);
    return ok(account && { id: account.id, displayName: account.name });
  },
  examples: [
    {
      name: "leaves out the role",
      input: { accountId: "cus_ada" },
      given: { accountLookup: { findById: { id: "cus_ada", name: "Ada", role: "customer" } } },
      expect: { output: { id: "cus_ada", displayName: "Ada" } },
    },
    {
      name: "returns nothing for an unknown account",
      input: { accountId: "nobody" },
      given: { accountLookup: { findById: null } },
      expect: { output: null },
    },
  ],
});
