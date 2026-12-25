# `fuchsiajs`

Core runtime and framework primitives for FuchsiaJS.

> **Note:** The APIs below are currently **unreleased** on `main` and will first ship in `0.1.0`.

## Primitives

### Schema (`t`)

- `t.string()`, `t.int()` (with `.min(n)`), `t.boolean()`, `t.date()`, `t.id(entity)`, `t.enum(values)`
- `t.object(fields)`, `t.array(element)`, `t.optional(inner)`
- `.parse(input)` returns a `ValidationResult` without throwing, and `.toIr()` returns a serializable `TypeIr`

### Domain

- `value(name, schema, methods?)` — immutable values with `create`, `parse`, `refine`, and optional static methods
- `event(name, schema)` — typed domain events with `create` and `parse`
- `aggregate(name, { state, errors, invariants?, actions })` — immutable aggregates, whose state has an `id`, with `create`, `rehydrate`, and actions returning a `Result`

### Application & Ports

- `defineRoles(...names)` — role definitions and `roles.any(...)` access sets
- `guard({ access, input, uses, check })` — data-dependent access that passes a typed `resource` to the operation
- `writePort<Methods>(name)` / `readPort<Methods>(name)` / `repository(Aggregate)` / `.pick(...methods)` / `adapter(port, implementation)` — interfaces to things outside the application, and their implementations
- `command(config)` / `query(config)` — typed operations with `access`, `input`, `output`, `errors`, `uses`, `run`, and `examples`
- `policy({ on, uses, run })` — reactions to domain events after a command commits
- `page(config)` — server-rendered pages using a `template` file path or a `view`
- `OperationExecutor`, `PageExecutor`, `PolicyDispatcher`, `UnitOfWork` — the pipeline without HTTP
- `ContextLayout` — context folder layout, path parsing, and import boundary rules

### HTTP

- `serve(options)` — `node:http` server for `POST /rpc/<context>.<operation>`, `GET /<context>/<page>`, `GET /public/*`, and `GET /schema`
- `loadContexts(directory)` — discovers operations, pages, and policies
- `createCookieSession(options)` — signed cookie sessions and CSRF tokens

### Testing

- `runExamples(entries, options?)` — runs the `examples` of a record of operations or pages in memory, with `given` port stubs, and compares output, saved state, and events
