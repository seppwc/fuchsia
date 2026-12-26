---
"fuchsiajs": minor
"@fuchsiajs/postgres": minor
---

Deliver events reliably, with an outbox.

- `serve({ outbox: { store } })` stores the events of a command in its transaction, and runs policies from there. A policy that fails is retried on its own, with a growing delay, up to 15 times.
- `OutboxRelay` runs the policies in another process.
- Policies receive an `idempotencyKey`, which stays the same when they are retried.
- Adds `@fuchsiajs/postgres`, with `postgresTransaction()` and `postgresOutbox()`.
- **Breaking:** `loadContexts()` returns `policies` as a record keyed by `<context>.<name>`, like operations and pages. `serve({ contexts })` and `PolicyDispatcher` take the same record instead of an array.
