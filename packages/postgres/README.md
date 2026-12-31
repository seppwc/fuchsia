# `@fuchsiajs/postgres`

PostgreSQL transactions, outbox, idempotency keys, and saga store for FuchsiaJS.

```ts
import pg from "pg";
import { postgresOutbox, postgresTransaction } from "@fuchsiajs/postgres";
import { app } from "fuchsiajs";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

export const application = app({
  contexts: new URL("./contexts", import.meta.url),
  transaction: postgresTransaction(pool),
  outbox: { store: postgresOutbox(pool) },
});
```

- `postgresTransaction(pool)` — runs each command, subscriber, and saga step in a transaction. Adapters receive a client of `pool` as `tx`
- `postgresOutbox(pool)` — stores events in the table `fuchsia_outbox`. Create it with [`outbox.sql`](./outbox.sql), for example in a migration
- `postgresIdempotency()` — remembers commands that were sent with an `Idempotency-Key`, in the table `fuchsia_idempotency`. Create it with [`idempotency.sql`](./idempotency.sql)
- `postgresSagas()` — stores the progress of [sagas](../../apps/docs/pages/docs/building-blocks/sagas.mdx) in the table `fuchsia_sagas`, for `sagas: { store: postgresSagas() }`. Create it with [`sagas.sql`](./sagas.sql)

Use `tx` for the reads in your adapters too, and `pool` only where `tx` is `undefined`. Commands that each hold a connection and wait for a second one can wait for each other forever.

Keep the isolation level at `READ COMMITTED`, the default. With a stricter one, a request that repeats an `Idempotency-Key` while the first is still running fails, instead of waiting for its result.

`pg` is a peer dependency. See [Reliable Events](../../apps/docs/pages/docs/tutorials/outbox.mdx) for a complete setup.
