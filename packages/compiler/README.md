# `@fuchsiajs/compiler`

Ahead-of-time compiler and build transforms for FuchsiaJS.

## `checkProject(projectRoot, options?)`

`checkProject` loads one TypeScript `Program` for `projectRoot`, runs pre-emit type-checking, and executes all `CheckRule` functions. Options: `rules`, `extraRules`, and `typeCheck`. A diagnostic with `failsFrom` is a warning until that version of FuchsiaJS, and fails from then on.

A `fuchsia.config.json` in `projectRoot` can [turn off rules](../../apps/docs/pages/docs/tools/architecture-rules.mdx#turn-off-a-rule). `loadProjectConfig(projectRoot)` reads it, and returns `{ disabledRules }`.

### Built-in rules (`DEFAULT_CHECK_RULES`)

The rules look at what a name refers to. They find a definition or a global under another name, and ignore your own function that is only named `query()`.

[Architecture Rules](../../apps/docs/pages/docs/tools/architecture-rules.mdx#rules) lists them, with the ID and the export of each one, what it enforces, and how to write your own.

## `buildProject({ projectRoot, outDir? })`

Compiles the source directory to JavaScript in `outDir` (default `dist`), and copies templates and `public/`. Replaces the import aliases `@/` and `~/` with relative paths. Generates `manifest.js`, which imports every operation, page, subscriber, saga, contract, and adapter file. Returns `outDir`, `emittedFiles`, `copiedTemplates`, and `copiedAssets`. Does not check types. Used by `fuchsia build`.
