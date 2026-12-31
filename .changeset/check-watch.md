---
"@onacea/cli": minor
---

`onacea check --watch` checks the project again when its files change. `onacea dev` now runs the rules beside the app, and prints problems with `[onacea check]` in front. It does not run the examples; `--no-check` turns the rules off. `onacea check --no-examples` runs only the rules, as does `check({ runExamples: false })` of `ProjectChecker`.
