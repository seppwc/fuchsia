# `@fuchsiajs/core`

Core runtime and framework primitives for FuchsiaJS.

> **Note:** The APIs below are currently **unreleased** on `main` and have not yet shipped in a published version.

## Primitives

### Schema (`t`)

- `t.string()`, `t.int()`, `t.number()`, `t.boolean()`, `t.id(kind)`, `t.enum(values)`
- `t.object(shape)`, `t.array(item)`, `t.optional(inner)`, `t.nullable(inner)`
- `.refine(predicate, message)` for custom invariants and `.toIr()` for `TypeIr` / `SchemaDocument` serialization

### Domain

- `value(name, schema, methods?)` — immutable, JSON-serializable value objects with optional static methods
- `event(type, schema)` — typed domain events
- `aggregate(name, config)` — immutable aggregates with `create`, `rehydrate`, `fail`, `emit`, and domain actions returning `Result`

### Application & Ports

- `defineRoles(...names)` — role definitions and `roles.any(...)` access sets
- `port(name)` / `readPort(name)` / `.pick(...methods)` / `adapter(port, impl)` — capability-typed write and read ports
- `command(config)` / `query(config)` — typed operations with `access`, `input`, `output`, `errors`, `uses`, `run`, and `examples`
- `ContextLayout` — context folder layout, RPC path parsing, and import boundary rules
- `OperationExecutor` — pure operation execution over `AuthPort`, `TransactionPort`, and `EventDispatcherPort`

### Testing

- `runExamples(operations)` — executes `command` and `query` `examples` in-memory against static or function-based `given` fakes without HTTP or a database
