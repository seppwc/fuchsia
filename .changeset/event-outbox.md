---
"fuchsiajs": minor
"@fuchsiajs/postgres": minor
---

Deliver events reliably, with an outbox.

- `app({ outbox: { store } })` stores the events of a command in its transaction, and runs subscribers from there. A subscriber that fails is retried on its own, with a growing delay, up to 15 times.
- `OutboxRelay` runs the subscribers in another process.
- Subscribers receive an `idempotencyKey`, which stays the same when they are retried.
- Adds `@fuchsiajs/postgres`, with `postgresTransaction()` and `postgresOutbox()`.
- **Breaking:** `loadContexts()` returns `subscribers` as a record keyed by `<context>.<name>`, like operations and pages. `app({ contexts })` and `SubscriberDispatcher` take the same record instead of an array.
