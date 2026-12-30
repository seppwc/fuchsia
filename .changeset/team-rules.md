---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Write rules for your team. `fuchsia new rule acme/no-moment` creates one in `rules/no-moment/`, with a test, and `fuchsia check` finds it. `rule()` from the new entry point `fuchsiajs/rules` defines a rule with its reason, and gives it `findImports()`, `findDefinitions()`, and `findGlobals()`. `testRule()` runs it on a few lines of code. `extends` in `fuchsia.config.json` adds the rules of a package.
