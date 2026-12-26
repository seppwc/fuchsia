# `@fuchsiajs/cli`

Command-line interface for FuchsiaJS.

## Requirements

- Node.js `>=22.6` (`22.6`–`22.17` need `NODE_OPTIONS=--experimental-strip-types`)

## Commands

- `fuchsia new app <name>` — Create a runnable app in a new directory.
- `fuchsia new context <name>` — Create a bounded context directory with standard subfolders and `events.ts`. Names must be kebab-case.
- `fuchsia new <kind> <context>/<name>` — Create an `aggregate`, `port`, `guard`, `command`, `query`, `page`, or `policy` in its folder. `fuchsia check` fails until you choose its `access` (or, for a policy, its event).
- `fuchsia new agents` — Create an `AGENTS.md` that teaches the conventions to coding agents.
- `fuchsia dev [--port <port>]` — Run `src/app.ts` with Node native type-stripping and restart on source changes. `--port` sets the `PORT` environment variable.
- `fuchsia check` — Run compiler diagnostics (`@fuchsiajs/compiler`) and the examples of operations and template pages (`fuchsiajs`). Pages with a `view` are skipped with a warning.
- `fuchsia build [--out <dir>]` — Compile the project to JavaScript in `dist/` or `<dir>`, and copy templates and `public/`.
- `fuchsia rpc-types --out <file>` — Write an `api` that describes the operations, for `createRpcClient()` in [`@fuchsiajs/rpc-client`](../rpc-client/README.md).
