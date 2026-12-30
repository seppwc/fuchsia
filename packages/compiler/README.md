# `@fuchsiajs/compiler`

Ahead-of-time compiler and build transforms for FuchsiaJS.

## `checkProject(projectRoot, options?)`

`checkProject` loads one TypeScript `Program` for `projectRoot`, runs pre-emit type-checking, and executes all `CheckRule` functions. Options: `rules`, `extraRules`, and `typeCheck`. A diagnostic with `failsFrom` is a warning until that version of FuchsiaJS, and fails from then on.

### Built-in rules (`DEFAULT_CHECK_RULES`)

The rules look at what a name refers to. They find a definition or a global under another name, and ignore your own function that is only named `query()`.

- `context-layout` (`contextLayoutRule`): Requires every module that the rules limit to be part of the TypeScript project, without `@ts-nocheck`, every module in `src/contexts/` to belong to a layer, every module in `src/pages/` to be a page or in a subfolder, and definitions to be written inline, with one named export that matches the file name.
- `definition-location` (`definitionLocationRule`): Requires each definition, such as `command()` or `adapter()`, to be in its folder of the context layout, except in tests.
- `context-boundary` (`contextBoundaryRule`): Enforces same-context layer imports, cross-context isolation (only `adapters/` can import another context's `index.ts`, also not through a file outside the contexts, and `subscribers/` and `sagas/` the events of that `index.ts`. Importing `events.ts` warns until version 1.0.0), and that only `adapters/` import project files outside `src/contexts/`. Every layer may import `src/shared/`, which may import only its own files. Pages in `src/pages/` may import only `src/access/roles.ts`, `src/shared/`, and each other. Only `adapters/` import files outside the project by a relative path.
- `import-paths` (`importPathsRule`, unreleased): Limits relative imports in `src/` to one `../` that stays in the context. Other files are imported with `@/` for `src/contexts/`, or `~/` for `src/`. `@/ordering` is the `index.ts` of that context.
- `context-contract` (`contextContractRule`): Requires each method of a `contract()` to have one query with the same schema in its context, that needs no actor, and rejects contexts that call each other in a loop.
- `package-imports` (`packageImportsRule`): Allows only `adapters/` to import packages and modules of Node.js in a context. Pages may import the package that the `library` of the `renderer` in `src/app.ts` names, such as `preact`.
- `adapter-io` (`adapterIoRule`): Allows only `adapters/` to use `fetch`, `WebSocket`, `XMLHttpRequest`, `EventSource`, and `process` in a context.
- `global-roles` (`globalRolesRule`): Requires `defineRoles()` to be in `src/access/roles.ts`, which contexts share, and keeps functions, classes, I/O, and settings out of that file.
- `no-domain-io` (`domainPurityRule`): Allows `domain/` to import only its own domain, `src/shared/`, and the domain primitives of `fuchsiajs`, and rejects I/O, clocks, randomness, timers, and `process`. The same goes for `src/shared/`, which may use only `t` and types.
- `domain-loops` (`domainLoopsRule`, unreleased): Keeps the subfolders of a `domain/` from importing each other in a loop. Warns until version 1.0.0.
- `port-declaration` (`portDeclarationRule`): Allows only `readPort()`, `writePort()`, and `repository()` declarations and types in `ports/`, and imports only from `fuchsiajs`, the same context, and `src/shared/`.
- `read-port-only` (`portUsageRule`): Requires `query()`, `guard()`, and `page()` `uses` entries to be `readPort()` instances (rejects `repository()` and `writePort()`).
- `single-save` (`portUsageRule`): Limits the `run()` of a `command()` or `subscriber()`, and each `run()`, `undo()`, and `onFailed()` of a `saga()`, to one repository `.save()` call.
- `no-rehydrate` (`noRehydrateRule`): Forbids `rehydrate()` of an aggregate in the same functions, because it skips the actions.
- `checked-action-result` (`actionResultRule`): Requires the `run()` of a `command()` or `subscriber()` to use the result of every aggregate action that can fail.
- `saga-steps` (`sagaStepsRule`): Requires a `saga()` to list exactly the steps in its `steps/` folder.
- `use-factory` (`useFactoryRule`): Forbids `create()` of an aggregate that has a `factory()` in the `run()` of a `command()` or `subscriber()`.
- `single-create` (`singleCreateRule`): Limits each method of a `factory()` to one kind of aggregate.
- `thin-run` (`thinRunRule`): Enforces thin coordination in `run()` and `page()` `load()` (at most 15 statements, failure-guard `if` only, no loops, ternaries, arithmetic, `switch`, array logic, or helper functions).
- `operation-rules` (`operationRulesRule`): Requires `access` and non-empty `examples`, and forbids operation-to-operation calls and `actor.role` inside `run()` and `load()`.
- `success-example` (`successExampleRule`): Requires an example that succeeds, unless the operation only returns failures. Warns until version 1.0.0.
- `template-and-public` (`templateAndPublicRule`): Requires page template files to exist, validates their markup, checks their expressions against `data`, and requires static `/public/` paths to exist.

## `buildProject({ projectRoot, outDir? })`

Compiles the source directory to JavaScript in `outDir` (default `dist`), and copies templates and `public/`. Replaces the import aliases `@/` and `~/` with relative paths. Generates `manifest.js`, which imports every operation, page, subscriber, and saga. Returns `outDir`, `emittedFiles`, `copiedTemplates`, and `copiedAssets`. Does not check types. Used by `fuchsia build`.
