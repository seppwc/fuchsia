---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

A context can ask another one for data. It offers a `contract()` in its `index.ts`, with the schemas of its queries and its events:

```ts
export const Accounts = contract("accounts", { methods: { find: findAccountSchema } });
```

An adapter of the context that asks calls it, so operations still know only their own ports:

```ts
export const accountsNameLookup = adapter(
  NameLookup,
  { uses: { accounts: Accounts.pick("find") } },
  ({ uses }) => ({
    nameOf: async (id) => (await uses.accounts.find({ accountId: id }))?.displayName ?? "Someone",
  }),
);
```

A query with `access: "internal"` can be called only this way, and has no URL. `fuchsia check` has a new rule, `context-contract`. `schemas.ts` and `index.ts` directly in a context now have this meaning, and were rejected before.
