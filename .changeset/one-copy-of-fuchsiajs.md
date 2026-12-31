---
"@fuchsiajs/cli": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/typescript-plugin": minor
---

Use the `fuchsiajs` of the app, as a peer dependency. If an app updated only `fuchsiajs`, a package manager could install a second copy for `fuchsia check`, which then rejected every failure of an aggregate action with `Expected a result from ok() or fail.<error>()`.
