---
"@fuchsiajs/cli": minor
---

`fuchsia check --watch` checks the project again when its files change. `fuchsia dev` now runs the rules beside the app, and prints problems with `[fuchsia check]` in front. It does not run the examples; `--no-check` turns the rules off. `fuchsia check --no-examples` runs only the rules, as does `check({ runExamples: false })` of `ProjectChecker`.
