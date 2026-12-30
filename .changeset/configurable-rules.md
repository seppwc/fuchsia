---
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Turn off rules of `fuchsia check` in a `fuchsia.config.json` in the root of the project: `{ "rules": { "thin-run": "off" } }`. Every rule is on by default, and `typescript` and `context-layout` always are. The check names the rules that are off, also in the `disabledRules` of `--json`. `loadProjectConfig()` of the compiler reads the file.
