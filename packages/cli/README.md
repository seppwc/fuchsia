# `@fuchsiajs/cli`

Command-line interface for FuchsiaJS.

## Requirements

- Node.js `>=22.6` (`22.6`–`22.17` need `NODE_OPTIONS=--experimental-strip-types`)

## Commands

- `fuchsia new app <name>` — Create a runnable app in a new directory.
- `fuchsia new context <name>` — Create a bounded context directory with standard subfolders and `events.ts`. Names must be kebab-case.
- `fuchsia new <kind> <context>/<name>` — Create an `aggregate`, `entity`, `factory`, `strategy`, `port`, `guard`, `command`, `query`, `page`, `subscriber`, or `saga` in its folder. `fuchsia check` fails until you choose its `access` (or, for a subscriber or saga, its event).
- `fuchsia new <kind> <context>/<folder>/<name>` — The same in a subfolder, such as `domain/pricing/`, for an `aggregate`, `entity`, `factory`, `strategy`, `port`, or `guard`.
- `fuchsia new page <name>` — Create a page that belongs to no context in `src/pages/`, served at `/<name>`, or at `/` for `index`.
- `fuchsia new step <context>/<saga>/<name>` — Create a step of a saga. `fuchsia check` fails until you write its `undo` and list it in the saga.
- `fuchsia new rule <team>/<name>` — Create a rule of your team in `rules/<name>/`, with a test. `fuchsia check` fails until you write its `why`.
- `fuchsia new agents` — Create an `AGENTS.md` that teaches the conventions to coding agents.
- `fuchsia dev [--port <port>] [--no-check]` — Run `src/server.ts` with Node native type-stripping and restart on source changes. `--port` sets the `PORT` environment variable. Also runs the rules of `fuchsia check` after each change, without the examples; `--no-check` turns that off.
- `fuchsia check [--json | --watch] [--no-examples]` — Run compiler diagnostics (`@fuchsiajs/compiler`) and the examples of operations and template pages (`fuchsiajs`). Pages with a `view` are skipped with a warning. `--json` prints the result as JSON, `--watch` checks again when files change, and `--no-examples` only runs the rules. A `fuchsia.config.json` can [turn rules off, or let them warn](../../apps/docs/pages/docs/tools/architecture-rules.mdx#configure-rules). Also runs the [rules of your team](../../apps/docs/pages/docs/tools/team-rules.mdx).
- `fuchsia build [--out <dir>]` — Compile the project to JavaScript in `dist/` or `<dir>`, and copy templates and `public/`. The generated `manifest.js` imports every operation, page, subscriber, saga, contract, and adapter file, so that the app does not search for them when it starts.
- `fuchsia build --context <name> [--out <dir>]` — Compile one context to JavaScript with type declarations, as a package for other apps.
- `fuchsia openapi` — Print an OpenAPI description of the operations of the project.
- `fuchsia mcp` — Serve the project to a [coding agent](../../apps/docs/pages/docs/tools/coding-agents.mdx) as Model Context Protocol tools, over standard input and output.
- `fuchsia rpc-types --url <openapi-url> --out <file> [--header "<name>: <value>"]` — Request the [OpenAPI document](../../apps/docs/pages/docs/http/openapi.mdx) of a running app, and write a typed `createClient()` for its operations. The file uses [`@fuchsiajs/rpc-client`](../rpc-client/README.md).

## Import aliases

In a project, `@/` is `src/contexts/`, and `~/` is `src/`. `@/ordering` is the `index.ts` of that context. The commands resolve them. To run a file yourself, use `node --import @fuchsiajs/cli/aliases src/worker.ts`. The [layout](../../apps/docs/pages/docs/building-blocks/layout.mdx#import-paths) describes when to use them.
