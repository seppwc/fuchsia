---
"fuchsiajs": minor
---

Run several subscribers and saga steps of an outbox at once, with `app({ outbox: { store, relay: { concurrency: 5 } } })` or `new OutboxRelay({ concurrency: 5 })`. One slow subscriber then no longer holds up the others. The default is still 1. Each needs its own database connection.
