# `@fuchsiajs/compiler`

Ahead-of-time compiler and build transforms for FuchsiaJS.

## `checkProject(projectRoot, options?)`

`checkProject` loads one TypeScript `Program` for `projectRoot`, runs pre-emit type-checking, and executes all `CheckRule` functions. Options: `rules`, `extraRules`, and `typeCheck`. Each diagnostic has a `severity`, `"error"` or `"warning"`. A warning with `failsFrom` is an error from that version of FuchsiaJS.

A `fuchsia.config.json` in `projectRoot` can [turn rules off, or let them warn](../../apps/docs/pages/docs/tools/architecture-rules.mdx#configure-rules). `loadProjectConfig(projectRoot)` reads it.

`checkProgram(program, projectRoot)` runs only the built-in rules, on a `ts.Program` that exists already. [`@fuchsiajs/typescript-plugin`](../typescript-plugin/README.md) uses it.

### Built-in rules (`DEFAULT_CHECK_RULES`)

The rules look at what a name refers to. They find a definition or a global under another name, and ignore your own function that is only named `query()`.

[Architecture Rules](../../apps/docs/pages/docs/tools/architecture-rules.mdx#rules) lists them, with the ID and the export of each one, and what it enforces.

### Your own rules

`rule()` and `testRule()` are in [`fuchsiajs/rules`](../core/README.md#rules-fuchsiajsrules). `loadTeamRules(projectRoot)` imports the rules in `rules/`, and those of the packages in `extends`. Pass them to `checkProject()` as `extraRules`.

[Rules of Your Team](../../apps/docs/pages/docs/tools/team-rules.mdx) describes them.

## `buildProject({ projectRoot, outDir? })`

Compiles the source directory to JavaScript in `outDir` (default `dist`), and copies templates and `public/`. Replaces the import aliases `@/` and `~/` with relative paths. Generates `manifest.js`, which imports every operation, page, subscriber, saga, contract, and adapter file. Returns `outDir`, `emittedFiles`, `copiedTemplates`, and `copiedAssets`. Does not check types. Used by `fuchsia build`.

## `buildContextPackage({ projectRoot, context, outDir? })`

Compiles one context with a `package.ts` to JavaScript and type declarations, together with what it imports from the rest of `src/`. Returns `outDir`, `entry`, which belongs in the `exports` of `package.json`, and `emittedFiles`. Throws if the context imports another one, or has type errors. Used by `fuchsia build --context <name>`.
