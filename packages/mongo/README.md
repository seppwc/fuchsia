# `@fuchsiajs/mongo`

MongoDB transactions, outbox, idempotency keys, and saga store for FuchsiaJS.

> **Unreleased.**

```ts
import { mongoOutbox, mongoTransaction } from "@fuchsiajs/mongo";
import { app } from "fuchsiajs";
import { MongoClient } from "mongodb";

const client = new MongoClient(process.env.MONGODB_URL ?? "mongodb://127.0.0.1:27017/shop");

export const application = app({
  contexts: new URL("./contexts", import.meta.url),
  transaction: mongoTransaction(client),
  outbox: { store: mongoOutbox(client.db()) },
});
```

- `mongoTransaction(client)` — runs each command, subscriber, and saga step in a transaction. Adapters receive a `ClientSession` as `tx`, and must pass it to every read and write as `{ session }`
- `mongoOutbox(database)` — stores events in the collection `fuchsia_outbox`
- `mongoIdempotency(database)` — remembers commands that were sent with an `Idempotency-Key`, in the collection `fuchsia_idempotency`
- `mongoSagas(database)` — stores the progress of [sagas](../../apps/docs/pages/docs/core/sagas.mdx) in the collection `fuchsia_sagas`, for `sagas: { store: mongoSagas(database) }`

Use the same client for all of them, and for your repositories.

## Requirements

- **A replica set**, which can have a single member. MongoDB has no transactions without one.
- **The `mongodb` driver**, version 6, 7, or 8. It is a peer dependency.

## Transactions can run more than once

When two transactions write the same document, MongoDB rolls one back, and `mongoTransaction()` runs it again from the start. Its changes in the database happen once, but an effect outside the database, such as an email, can happen twice. Put such effects in a subscriber, and use its `idempotencyKey`.

By default, MongoDB ends a transaction that takes longer than 60 seconds.

## Indexes

MongoDB creates the collections when they are first used. Create this index for the outbox, for example in a migration, or each search for an event reads the whole collection:

```js
db.fuchsia_outbox.createIndex({ abandonedAt: 1, availableAt: 1, position: 1 });
```

To forget idempotency keys after a day, add an index that expires them:

```js
db.fuchsia_idempotency.createIndex({ createdAt: 1 }, { expireAfterSeconds: 86400 });
```

See the [MongoDB tutorial](../../apps/docs/pages/docs/tutorials/mongodb.mdx) for a complete setup.
