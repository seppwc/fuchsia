# `@fuchsiajs/cli`

Command-line interface for FuchsiaJS.

## Requirements

- Node.js `>=22.6` (`22.6`–`22.17` need `NODE_OPTIONS=--experimental-strip-types`)

## Commands

- `fuchsia new app <name>` — Create a runnable app in a new directory.
- `fuchsia new context <name>` — Create a bounded context directory with standard subfolders and `events.ts`. Names must be kebab-case.
- `fuchsia new <kind> <context>/<name>` — Create an `aggregate`, `entity`, `factory`, `strategy`, `port`, `guard`, `command`, `query`, `page`, `subscriber`, or `saga` in its folder. `fuchsia check` fails until you choose its `access` (or, for a subscriber or saga, its event).
- `fuchsia new page <name>` — Create a page that belongs to no context in `src/pages/`, served at `/<name>`, or at `/` for `index`. _(unreleased)_
- `fuchsia new step <context>/<saga>/<name>` — Create a step of a saga. `fuchsia check` fails until you write its `undo` and list it in the saga. _(unreleased)_
- `fuchsia new agents` — Create an `AGENTS.md` that teaches the conventions to coding agents.
- `fuchsia dev [--port <port>]` — Run `src/server.ts` with Node native type-stripping and restart on source changes. `--port` sets the `PORT` environment variable.
- `fuchsia check [--json]` — Run compiler diagnostics (`@fuchsiajs/compiler`) and the examples of operations and template pages (`fuchsiajs`). Pages with a `view` are skipped with a warning. `--json` prints the result as JSON _(unreleased)_.
- `fuchsia build [--out <dir>]` — Compile the project to JavaScript in `dist/` or `<dir>`, and copy templates and `public/`. The generated `manifest.js` imports every operation, page, subscriber, and saga, so that the app does not search for them when it starts _(unreleased)_.
- `fuchsia schema` — Print the operations of the project, with their inputs, outputs, and errors, as JSON. _(unreleased)_
- `fuchsia mcp` — Serve the project to a [coding agent](../../apps/docs/pages/docs/coding-agents.mdx) as Model Context Protocol tools, over standard input and output. _(unreleased)_
- `fuchsia rpc-types --url <schema-url> --out <file> [--header "<name>: <value>"]` — Request the [schema](../../apps/docs/pages/docs/core/server.mdx) of a running app, and write a typed `createClient()` for its operations. The file uses [`@fuchsiajs/rpc-client`](../rpc-client/README.md). _(unreleased)_
