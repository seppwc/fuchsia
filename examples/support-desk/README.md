# Support Desk

The finished app from the [Build a Support Desk](../../apps/docs/pages/docs/tutorials/support-desk.mdx) tutorial. Customers open tickets, and support agents close them. It uses an aggregate, ports, roles, a guard, commands, queries, a policy between two contexts, and SQLite.

## Run it

You need Node.js `>=22.18` and pnpm. From the root of the repository:

```bash
pnpm install
pnpm --filter "support-desk^..." build
cd examples/support-desk
pnpm dev
```

In another terminal, open a ticket as a customer, then list the open tickets as an agent:

```bash
curl -X POST http://127.0.0.1:3000/rpc/tickets.openTicket \
  -H 'authorization: Bearer customer' \
  -H 'content-type: application/json' \
  -d '{"subject":"Cannot log in"}'

curl http://127.0.0.1:3000/rpc/tickets.listOpenTickets \
  -H 'authorization: Bearer agent'
```

The [tutorial](../../apps/docs/pages/docs/tutorials/support-desk.mdx#9-try-it) has more to try. Tickets are saved in `support-desk.db`. Delete that file to start again.

`pnpm check` type-checks the app, enforces the architecture rules, and runs the examples. `pnpm build` and `pnpm start` run the compiled app.

## Copy it

To use the app outside this repository, replace each `workspace:*` in `package.json` with a published version.

## Change it

The code here must be the same as the code in the tutorial, and a test checks that. Change both together.
