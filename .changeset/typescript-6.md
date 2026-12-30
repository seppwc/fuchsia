---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Support TypeScript 6 next to 5.9. If TypeScript 6 cannot find `process`, add `"types": ["node"]` to the `compilerOptions` of your `tsconfig.json`. Apps from `fuchsia new app` have that already.
