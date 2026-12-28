---
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Generate a manifest of the app when it is built.

- `fuchsia build` writes `manifest.js`, which imports every operation, page, and subscriber, keyed by name. The built app uses it instead of reading `contexts/` when it starts, so it can be bundled into one file.
- **Breaking:** `src/app.ts` has to contain `contexts: new URL("./contexts", import.meta.url)`, written like that.
- The build rejects files that do not fit the context layout, as `fuchsia check` does.
