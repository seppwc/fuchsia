---
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

`fuchsia check` looks at what a name refers to, instead of only at the name:

- A function of your own named `query()`, `page()`, or `guard()`, such as a database helper, is no longer checked as a definition. A field named `performance`, or the `role` of an `actor` that is not the caller, is no longer reported either.
- **Breaking:** definitions, globals, and `actor` are also found under another name, such as `import { guard as allow }`, `const Clock = Date`, `globalThis["fetch"]`, and `const caller = actor`. Definitions must be called as imported from `fuchsiajs`, not through a variable or a wrapper. An early return through a variable named `fail` is only a failure guard if it returns a failure.
