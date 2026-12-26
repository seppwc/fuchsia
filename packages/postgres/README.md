# `@fuchsiajs/postgres`

PostgreSQL transactions and outbox for FuchsiaJS.

> **Unreleased.**

```ts
import pg from "pg";
import { postgresOutbox, postgresTransaction } from "@fuchsiajs/postgres";
import { serve } from "fuchsiajs";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

await serve({
  contexts: "./src/contexts",
  transaction: postgresTransaction(pool),
  outbox: { store: postgresOutbox(pool) },
});
```

- `postgresTransaction(pool)` — runs each command and policy in a transaction. `save()` receives a client of `pool` as `tx`
- `postgresOutbox(pool)` — stores events in the table `fuchsia_outbox`. Create it with [`outbox.sql`](./outbox.sql), for example in a migration

Use a second pool for the reads in your adapters. With only one, commands that each hold a connection can wait for each other forever.

`pg` is a peer dependency. See [Reliable Events](../../apps/docs/pages/docs/tutorials/outbox.mdx) for a complete setup.
