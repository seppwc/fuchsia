---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
"@fuchsiajs/postgres": minor
---

Add `saga()` and `step()` for processes of several steps that are undone if one fails. Steps can wait for events, with a timeout.

- Sagas live in `sagas/<name>/<name>.saga.ts`, with their state in `<name>.state.ts` and their steps in `steps/<step>.step.ts`. `fuchsia check` runs their `examples`.
- They need `app({ outbox, sagas: { store } })`, where `store` is a `SagaStore`. `@fuchsiajs/postgres` has one, `postgresSagas()`.
- `OutboxStore.add` can receive a `delayMs` for a delivery, before which it must not be claimed.
