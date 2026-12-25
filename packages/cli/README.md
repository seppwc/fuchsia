# `@fuchsiajs/cli`

Command-line interface for FuchsiaJS.

> **Note:** The commands below are currently **unreleased** on `main` and have not yet shipped in a published version.

## Requirements

- Node.js `>=22.6` (`22.6`–`22.17` need `NODE_OPTIONS=--experimental-strip-types`)

## Commands

- `fuchsia new context <name>` — Create a bounded context directory with standard subfolders and `events.ts`. Names must be kebab-case.
- `fuchsia new command <context>/<name>` — Create `src/contexts/<context>/operations/<name>.op.ts`.
- `fuchsia new query <context>/<name>` — Create `src/contexts/<context>/operations/<name>.op.ts`.
- `fuchsia dev [--port <port>]` — Run `src/app.ts` (or `app.ts`) with Node native type-stripping and restart on source changes. `--port` sets the `PORT` environment variable.
- `fuchsia check` — Run compiler diagnostics (`@fuchsiajs/compiler`) and operation examples (`fuchsiajs`). Page examples are not run.
- `fuchsia build [--out <dir>]` — Build the project to `dist/` or `<dir>`.
