---
"@onacea/typescript-plugin": minor
"@onacea/compiler": minor
"@onacea/cli": minor
---

Add `@onacea/typescript-plugin`, which shows the problems that `onacea check` finds in editors that use the language server of TypeScript 5.9 or 6.

Diagnostics have an `endLine` and `endColumn`, also in `onacea check --json`. `checkProgram()` of the compiler runs the built-in rules on a program that exists already.
