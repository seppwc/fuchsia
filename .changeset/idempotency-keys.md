---
"fuchsiajs": minor
"@fuchsiajs/postgres": minor
"@fuchsiajs/rpc-client": minor
---

Repeat a command safely with an `Idempotency-Key`.

- `serve({ idempotency })` remembers the output of a command in its transaction, and returns it when the key is used again. Without a store, a command with a key gets a `400`.
- Adds `postgresIdempotency()` to `@fuchsiajs/postgres`.
- Calls of the typed client accept `{ idempotencyKey }`.
