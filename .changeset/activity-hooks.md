---
"fuchsiajs": minor
---

See what an app does, and log errors by default.

- The app option `onActivity` is called after every operation, page, subscriber, and saga step, with its name, request ID, outcome, and duration.
- The app option `tracing` connects a tool that has to be active while something runs, such as `@fuchsiajs/opentelemetry`.
- `OutboxRelay`, `OperationExecutor`, `PageExecutor`, and `SubscriberDispatcher` accept both too.
- **Breaking:** without `onError`, `app()` and `OutboxRelay` write errors to stderr instead of dropping them. To keep them silent, pass `onError: () => {}`.
