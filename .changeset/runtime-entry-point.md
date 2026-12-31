---
"fuchsiajs": minor
"@fuchsiajs/cli": minor
"@fuchsiajs/explorer": minor
"@fuchsiajs/mongo": minor
"@fuchsiajs/opentelemetry": minor
"@fuchsiajs/postgres": minor
"@fuchsiajs/swagger": minor
---

**Breaking:** what runs an app moved from `fuchsiajs` to `fuchsiajs/runtime`: `OperationExecutor`, `PageExecutor`, `UnitOfWork`, `RepositoryConflictError`, `SubscriberDispatcher`, `OutboxRelay`, `OutboxRecorder`, `DeliveryAbandonedError`, `connectContracts()`, `loadContexts()`, `loadAdapters()`, `loadPages()`, `buildOpenApiDocument()`, the interfaces `OutboxStore`, `SagaStore`, and `IdempotencyStore`, and the types that belong to them, such as `Tracing`. Change only the import. What you write an app with stays in `fuchsiajs`.
