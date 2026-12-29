import { command, t } from "fuchsiajs";
import { AccountLookup } from "../ports/account-lookup.ts";

// Demo only: anyone can sign in as anyone. The "Sign In with Cookies" tutorial checks a password.
export const signIn = command({
  access: "public",
  schema: {
    input: t.object({ accountId: t.string() }),
    output: t.object({ id: t.string(), role: t.string() }),
    errors: { unknownAccount: t.void() },
  },
  uses: { accountLookup: AccountLookup },
  async run({ input, uses, ok, fail }) {
    const account = await uses.accountLookup.findById(input.accountId);
    if (!account) return fail.unknownAccount();
    return ok({ id: account.id, role: account.role });
  },
  examples: [
    {
      name: "returns who signed in",
      input: { accountId: "cus_ada" },
      given: { accountLookup: { findById: { id: "cus_ada", name: "Ada", role: "customer" } } },
      expect: { output: { id: "cus_ada", role: "customer" } },
    },
    {
      name: "rejects an unknown account",
      input: { accountId: "nobody" },
      given: { accountLookup: { findById: null } },
      expect: { error: "unknownAccount" },
    },
  ],
});
