# `fuchsiajs`

Core runtime and framework primitives for FuchsiaJS.

## Primitives

### Schema (`t`)

- `t.string()` (with `.min(n)` and `.max(n)`), `t.int()` (with `.min(n)` and `.max(n)`), `t.boolean()`, `t.date()`, `t.void()`, `t.id(entity)`, `t.enum(values)`
- `t.string().format("email" | "uuid")`, `t.string().pattern(regex, message?)`, `t.number()`, `t.literal(value)`, `t.record(value)`, `t.discriminatedUnion(key, options)`
- `t.object(fields)`, `t.array(element)`, `t.union(options)`, `t.nullable(inner)`, `t.optional(inner)`
- `.parse(input)` returns a `ValidationResult` without throwing, and `.toIr()` returns a serializable `TypeIr`

### Domain

- `value(name, schema, methods?)` — immutable values with `create`, `parse`, `refine`, and optional methods, called as `price.add(tax)`. Compare two with `price.equals(total)`. `refine(predicate, { error: "emptySubject" })` names an error, which `tryCreate` returns
- `event(name, schema)` — typed domain events with `create` and `parse`
- `aggregate(name, { state, errors, invariants?, derived?, actions })` — aggregates, whose state has an `id`, with `create` and `rehydrate`. Only actions, called as `order.place()`, change the state of an instance, and they return a `Result`. `derived` functions, called as `order.canBeCancelled()`, answer questions about it
- `entity(name, schema, methods?)` — things with an `id` inside an aggregate, with `create`, `find`, `replace`, and `remove`, and a `list` schema that rejects duplicates
- `factory(name, { creates, errors, methods })` — the ways to create aggregates, called as `OrderFactory.fromCart(...)`. Methods can fail and emit events
- `strategy(name, { input, output, variants })` — one decision that can be made in several ways, called as `ShippingCost.flatRate(...)` or, by stored name, `ShippingCost.use(name, ...)`

### Application & Ports

- `defineRoles(...names)` — the roles of the application, in `src/access/roles.ts`, and `roles.any(...)` access sets
- `guard({ access, input, uses, check })` — data-dependent access that passes a typed `resource` to the operation
- `writePort<Methods>(name)` / `readPort<Methods>(name)` / `repository(Aggregate)` / `.pick(...methods)` / `adapter(port, implementation)` — interfaces to things outside the application, and their implementations
- `adapter(port, ({ tx, requestId, signal, deadline }) => methods)` — an implementation that uses the transaction, or knows which request it works for
- `command(config)` / `query(config)` — typed operations with `access`, `schema` (`input`, `output`, and `errors`), `uses`, `run`, and `examples`
- `contract(name, { methods, events })` — what a context offers to the others, in its `index.ts`. `adapter(port, { uses: { accounts: Accounts.pick("find") } }, ({ uses }) => methods)` calls it
- `subscriber({ on, uses, run, examples? })` — reactions to domain events after a command commits
- `saga(config)` / `step(name, config)` — processes of several steps, which are undone if a later one fails, and can wait for events
- `page(config)` — server-rendered pages using a `template` file path or a `view`

### HTTP

- `app(options)` — describes an application, to run with `serve(app)`, with `lambda(app)` from [`@fuchsiajs/lambda`](../lambda/README.md), or with `cloudFunction(app)` from [`@fuchsiajs/cloud-function`](../cloud-function/README.md)
- `app({ cors: { origins } })` — lets other sites call operations from a browser, without cookies
- `app({ health })` — serves `/health/live` and `/health/ready` for load balancers. `server.close({ drainMs, timeoutMs })` limits how long a shutdown takes
- `app({ onActivity })` — called after every operation, page, subscriber, and saga step, with its outcome and duration. `tracing` connects a tool such as OpenTelemetry
- `app({ rateLimit })` — answers too many requests with a `429`
- `app({ securityHeaders })` — changes the default content security policy and other security headers
- `app({ requestTimeoutMs })` — a time limit for adapters. Every request has an ID, from `X-Request-Id` or new, which `onError` and adapters receive
- `createRequestHandler(app)` — answers requests without a server, for other runtimes
- `serve(app, { port, hostname })` — `node:http` server for `/rpc/<context>.<operation>` (`GET` for queries, unless they set `method: "POST"`, and `POST` for commands), `GET /<context>/<page>`, `GET /` and `GET /<page>` for pages outside contexts, `GET /public/*`, and, if turned on with `openapi: { access }`, `GET /openapi.json`
- `contextPackage(contract, { context, options, requires, adapters })` — shares a context with other apps, in its `package.ts`. An app calls it with a `name`, for `app({ packages })`
- `createCookieSession(options)` — signed cookie sessions and CSRF tokens. Sessions last a day, and need HTTPS outside `localhost`, by default; `secret` can be a list, to change it without signing everyone out; `sessionCommands` names the commands that sign in and out

### Testing

- `runExamples(entries, options?)` — runs the `examples` of a record of operations, pages, or sagas in memory, with `given` port stubs, and compares output, saved state, and events

### Runtime (`fuchsiajs/runtime`)

For those who run an app in another way, or connect it to a database or a monitoring tool:

- `OperationExecutor`, `PageExecutor`, `SubscriberDispatcher`, `UnitOfWork` — the pipeline without HTTP
- `connectContracts(adapters, contexts)` — connects the contracts of contexts to the adapters that call them, outside `serve()`
- `OutboxRelay`, `OutboxRecorder`, `OutboxStore` — events that survive a crash, and subscribers that are retried
- `IdempotencyStore` — lets clients repeat a command safely with an `Idempotency-Key`
- `SagaStore` — keeps the progress of sagas
- `loadContexts(directory)` — discovers operations, pages, subscribers, sagas, and contracts
- `loadAdapters(directory, chosen?)` — imports the adapters in `adapters/<name>.adapter.ts` files, which `serve()` finds itself
- `loadPages(directory)` — discovers the pages in `src/pages/`
- `buildOpenApiDocument(operations, { name, version })` — the document served at `GET /openapi.json`
- `Activity`, `Tracing`, `OpenApiUi`, and other types for integrations

### Rules (`fuchsiajs/rules`)

A separate entry point, so that an app does not load it:

- `rule("<team>/<name>", { why, check })` defines a rule of your team for `fuchsia check`.
- `testRule(rule, files)` runs it on a few files, given as `{ path: code }`. It needs `@fuchsiajs/compiler` in the project.
- `check()` also gets the `program` and `checker` of TypeScript. They can change in any release, because they come from the TypeScript version in `@fuchsiajs/compiler`.

[Rules of Your Team](../../apps/docs/pages/docs/tools/team-rules.mdx) describes them.

### Internals (`fuchsiajs/internal`)

This entry point is only for `@fuchsiajs/compiler` and `@fuchsiajs/cli`. It can change in any release.
