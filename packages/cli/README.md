# `@fuchsiajs/cli`

Command-line interface for FuchsiaJS.

> **Note:** The commands below are currently **unreleased** on `main` and have not yet shipped in a published version.

## Requirements

- Node.js `>=22.6`

## Commands

- `fuchsia new context <name>` — Create a bounded context directory with standard subfolders and `events.ts`.
- `fuchsia new command <context>/<name>` — Create a command operation file in `src/contexts/<context>/operations/`.
- `fuchsia new query <context>/<name>` — Create a query operation file in `src/contexts/<context>/operations/`.
- `fuchsia dev [--port <port>]` — Start the app with Node native type-stripping and reload on source changes.
- `fuchsia check` — Run compiler diagnostics (`@fuchsiajs/compiler`) and operation examples (`@fuchsiajs/core`).
