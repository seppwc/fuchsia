---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

`app()` finds the adapters that files named `adapters/<name>.adapter.ts` export, so you no longer have to list them. An adapter in the `adapters` of `app()` replaces the one that was found for its port. Other files in `adapters/` work as before.

If you already have files with such names, their adapters are now used without being listed. For an `OutboxRelay` in a process of its own, `loadAdapters()` returns the same adapters.
