# `@fuchsiajs/compiler`

Ahead-of-time compiler and build transforms for FuchsiaJS.

> **Note:** All APIs and check rules below are **unreleased** on `main` and have not yet shipped in a published version.

## `checkProject(projectRoot, options?)`

`checkProject` loads one TypeScript `Program` for `projectRoot`, runs pre-emit type-checking, and executes all `CheckRule` functions. Options: `rules`, `extraRules`, and `typeCheck`.

### Built-in rules (`DEFAULT_CHECK_RULES`)

- `context-boundary` (`contextBoundaryRule`): Enforces same-context layer imports and cross-context isolation (only `policies/` can import another context's `events.ts`).
- `no-domain-io` (`domainAndPortsRule`): Rejects Node built-in modules, network calls (`fetch`, `WebSocket`, `XMLHttpRequest`, `EventSource`), clock reads (`Date.now()`, `new Date()`, `performance.now()`), randomness (`Math.random()`, `crypto.randomUUID()`), timers, and `process.*` in `domain/`.
- `read-port-only` (`domainAndPortsRule`): Requires `query()`, `guard()`, and `page()` `uses` entries to be `readPort()` instances (rejects `repository()` and write `port()`).
- `single-save` (`domainAndPortsRule`): Limits `command()` `run()` functions to at most one aggregate repository `.save()` call.
- `thin-run` (`thinRunRule`, `templateAndPublicRule`): Enforces thin coordination in `run()` and `page()` `load()` (at most 15 statements, failure-guard `if` only, no loops, arithmetic, `switch`, `.filter()`, `.reduce()`, or helper functions).
- `operation-rules` (`operationRulesRule`, `domainAndPortsRule`): Requires `access` and non-empty `examples`, forbids operation-to-operation calls, and forbids `actor.role` inside `run()` and `page()` `load()`.
- `template-and-public` (`templateAndPublicRule`): Requires page template files to exist, validates their markup, checks their expressions against `data`, and requires static `/public/` paths to exist.

## `buildProject({ projectRoot, outDir? })`

Compiles the source directory to JavaScript in `outDir` (default `dist`), and copies templates and `public/`. Returns `outDir`, `emittedFiles`, `copiedTemplates`, and `copiedAssets`. Does not check types. Used by `fuchsia build`.
