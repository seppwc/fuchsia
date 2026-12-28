---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Leave one way to write each thing, and reject code that the checks cannot read.

- `fail.<name>(data)` is the only way to build a failure, and `order.<action>()` the only way to run an action. Aggregate state needs an `id`.
- A command that returns `fail` rolls back, and a command saves at most one aggregate.
- Outcomes no longer contain HTTP status codes. `authenticate` replaces `auth`, and calls use `name`.
- Guards take `access` instead of `roles`, and what they return is the `resource` of the operation, not its `subject`. `errors` is required on pages and `uses` on policies.
- Repositories have only `get` and `save`. Use `readPort()` for other lookups. `writePort()` replaces `port()`, and `ports/` may contain only port declarations and types.
- `loadContexts()` returns records, reads `src/contexts/`, and rejects misplaced files. Operation, page, and policy files export one definition, named after the file: `export const placeOrder = command({ ... })`. `serve()` takes `pages` and `policies` through `contexts`.
- Examples of commands that can save declare `expect.saved` and `expect.events`.
- `fuchsia check` adds the `context-layout` rule and closes gaps in the others.
- `fuchsia new` scaffolds every kind of definition and an agent guide, and leaves `access` for you to decide.
- The app entry is `src/server.ts`, or `src/app.ts` without one.
