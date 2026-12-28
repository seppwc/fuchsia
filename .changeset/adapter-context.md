---
"fuchsiajs": minor
"@fuchsiajs/postgres": minor
"@fuchsiajs/mongo": minor
---

Give adapters the transaction, and tell them which request they work for.

- An adapter can be a function: `adapter(OrderRepository, ({ tx, requestId, signal, deadline }) => ({ get, save }))`. It runs for each call. Adapters that are plain objects still work.
- `tx` now reaches every method of every port that a command, subscriber, or saga step uses. Reads no longer need a second connection, so one PostgreSQL pool is enough.
- Every request has an ID, from the `X-Request-Id` header or new. The response, `authenticate`, `onError`, and adapters have it, and so do the subscribers and sagas that a command causes.
- `signal` aborts when the client disconnects or after the new app option `requestTimeoutMs`. For subscribers and saga steps in an outbox, it aborts when their lease ends.
- An adapter that wraps another one gets its methods with `source.implement(context)`.
- **Breaking:** `save()` of a repository adapter takes `(aggregate, events)`. Get `tx` from the context instead.
- **Breaking:** deliveries have a `requestId`, which an `OutboxStore` must store. The table in `outbox.sql` has a new column `request_id`.
- **Breaking:** `EventDispatcherPort.dispatch()` and `EventRecorderPort.record()` take the `requestId` as their last argument.
