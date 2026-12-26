---
"@fuchsiajs/cli": minor
---

Export the logic of the commands as classes: `Scaffolder`, `DevServer`, `ProjectChecker`, and `RpcClientGenerator`. They replace `runNewCommand()`, `runDevCommand()`, and `runCheckCommand()`. Instead of `runBuildCommand()`, use `buildProject()` from `@fuchsiajs/compiler`.
