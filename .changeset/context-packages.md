---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Share a context with other apps.

- `contextPackage()` in the `package.ts` of a context says which ports an app must implement, and what it can set.
- An app adds it with the option `packages` of `app()`: `billing({ name: "billing", options, adapters })`. The `name` decides the URLs, so an app can rename a context.
- `fuchsia check` allows `package.ts`, and lets subscribers and sagas import the contract of a package.
