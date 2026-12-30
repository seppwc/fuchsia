---
"@fuchsiajs/typescript-plugin": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Add `@fuchsiajs/typescript-plugin`, which shows the problems that `fuchsia check` finds in editors that use the language server of TypeScript 5.9 or 6.

Diagnostics have an `endLine` and `endColumn`, also in `fuchsia check --json`. `checkProgram()` of the compiler runs the built-in rules on a program that exists already.
