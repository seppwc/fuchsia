---
"onaceajs": minor
"@onacea/compiler": minor
"@onacea/cli": minor
---

Write rules for your team. `onacea new rule acme/no-moment` creates one in `rules/no-moment/`, with a test, and `onacea check` finds it. `rule()` from the new entry point `onaceajs/rules` defines a rule with its reason, and gives it `findImports()`, `findDefinitions()`, and `findGlobals()`. `testRule()` runs it on a few lines of code. `extends` in `onacea.config.json` adds the rules of a package.
