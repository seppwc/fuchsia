---
"fuchsiajs": minor
---

See what an app does, and log errors by default.

- The app option `observe` wraps every operation, page, subscriber, and saga step, with its name, request ID, outcome, and duration. `OutboxRelay`, `OperationExecutor`, `PageExecutor`, and `SubscriberDispatcher` accept it too.
- **Breaking:** without `onError`, `app()` and `OutboxRelay` write errors to stderr instead of dropping them. To keep them silent, pass `onError: () => {}`.
