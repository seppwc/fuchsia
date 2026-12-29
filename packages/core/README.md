# `fuchsiajs`

Core runtime and framework primitives for FuchsiaJS.

## Primitives

### Schema (`t`)

- `t.string()` (with `.min(n)` and `.max(n)`), `t.int()` (with `.min(n)` and, _unreleased_, `.max(n)`), `t.boolean()`, `t.date()`, `t.void()` _(unreleased)_, `t.id(entity)`, `t.enum(values)`
- `t.string().format("email" | "uuid")`, `t.string().pattern(regex, message?)`, `t.number()`, `t.literal(value)`, `t.record(value)`, `t.discriminatedUnion(key, options)` _(unreleased)_
- `t.object(fields)`, `t.array(element)`, `t.union(options)`, `t.nullable(inner)`, `t.optional(inner)`
- `.parse(input)` returns a `ValidationResult` without throwing, and `.toIr()` returns a serializable `TypeIr`

### Domain

- `value(name, schema, methods?)` — immutable values with `create`, `parse`, `refine`, and optional methods, called as `price.add(tax)`
- `event(name, schema)` — typed domain events with `create` and `parse`
- `aggregate(name, { state, errors, invariants?, actions })` — aggregates, whose state has an `id`, with `create` and `rehydrate`. Only actions, called as `order.place()`, change the state of an instance, and they return a `Result`
- `entity(name, schema, methods?)` — things with an `id` inside an aggregate, with `create`, `find`, `replace`, and `remove`, and a `list` schema that rejects duplicates _(unreleased)_
- `factory(name, { creates, errors, methods })` — the ways to create aggregates, called as `OrderFactory.fromCart(...)`. Methods can fail and emit events _(unreleased)_
- `strategy(name, { input, output, variants })` — one decision that can be made in several ways, called as `ShippingCost.flatRate(...)` or, by stored name, `ShippingCost.use(name, ...)` _(unreleased)_

### Application & Ports

- `defineRoles(...names)` — the roles of the application, in `src/access/roles.ts`, and `roles.any(...)` access sets
- `guard({ access, input, uses, check })` — data-dependent access that passes a typed `resource` to the operation
- `writePort<Methods>(name)` / `readPort<Methods>(name)` / `repository(Aggregate)` / `.pick(...methods)` / `adapter(port, implementation)` — interfaces to things outside the application, and their implementations
- `adapter(port, ({ tx, requestId, signal, deadline }) => methods)` — an implementation that uses the transaction, or knows which request it works for _(unreleased)_
- `command(config)` / `query(config)` — typed operations with `access`, `input`, `output`, `errors`, `uses`, `run`, and `examples`
- `subscriber({ on, uses, run })` — reactions to domain events after a command commits
- `saga(config)` / `step(name, config)` / `SagaStore` — processes of several steps, which are undone if a later one fails, and can wait for events _(unreleased)_
- `page(config)` — server-rendered pages using a `template` file path or a `view`
- `OutboxRelay`, `OutboxRecorder`, `OutboxStore` — events that survive a crash, and subscribers that are retried _(unreleased)_
- `IdempotencyStore` — lets clients repeat a command safely with an `Idempotency-Key` _(unreleased)_
- `OperationExecutor`, `PageExecutor`, `SubscriberDispatcher`, `UnitOfWork` — the pipeline without HTTP
- `ContextLayout` — context folder layout, path parsing, and import boundary rules
- `SiteLayout` — the same for the pages in `src/pages/` _(unreleased)_

### HTTP

- `app(options)` — describes an application, to run with `serve(app)`, with `lambda(app)` from [`@fuchsiajs/lambda`](../lambda/README.md), or with `cloudFunction(app)` from [`@fuchsiajs/cloud-function`](../cloud-function/README.md) _(unreleased)_
- `app({ cors: { origins } })` — lets other sites call operations from a browser, without cookies _(unreleased)_
- `app({ health })` — serves `/health/live` and `/health/ready` for load balancers. `server.close({ drainMs, timeoutMs })` limits how long a shutdown takes _(unreleased)_
- `app({ onActivity })` — called after every operation, page, subscriber, and saga step, with its outcome and duration. `tracing` connects a tool such as OpenTelemetry _(unreleased)_
- `app({ rateLimit })` — answers too many requests with a `429` _(unreleased)_
- `app({ securityHeaders })` — changes the default content security policy and other security headers _(unreleased)_
- `app({ requestTimeoutMs })` — a time limit for adapters. Every request has an ID, from `X-Request-Id` or new, which `onError` and adapters receive _(unreleased)_
- `createRequestHandler(app)` — answers requests without a server, for other runtimes _(unreleased)_
- `serve(app, { port, hostname })` — `node:http` server for `/rpc/<context>.<operation>` (`GET` for queries, unless they set `method: "POST"`, and `POST` for commands), `GET /<context>/<page>`, `GET /` and `GET /<page>` for pages outside contexts _(unreleased)_, `GET /public/*`, and, if turned on with `schema: { access }`, `GET /schema`
- `loadContexts(directory)` — discovers operations, pages, subscribers, and sagas
- `loadPages(directory)` — discovers the pages in `src/pages/` _(unreleased)_
- `createCookieSession(options)` — signed cookie sessions and CSRF tokens. Sessions last a day, and need HTTPS outside `localhost`, by default _(unreleased)_; `secret` can be a list, to change it without signing everyone out _(unreleased)_; `sessionCommands` names the commands that sign in and out
- `buildSchemaDocument(operations)` — the document served at `GET /schema`

### Testing

- `runExamples(entries, options?)` — runs the `examples` of a record of operations, pages, or sagas in memory, with `given` port stubs, and compares output, saved state, and events
