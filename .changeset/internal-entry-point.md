---
"fuchsiajs": minor
"@fuchsiajs/cli": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/typescript-plugin": minor
---

**Breaking:** `fuchsiajs` no longer exports what only the compiler and the CLI use: `ContextLayout`, `SiteLayout`, `ImportAliases`, `CONTEXT_FOLDERS`, `parseTemplate`, `TemplateError`, `readAppInfo`, `OperationMethod`, and the types that belong to them. They are in `fuchsiajs/internal`, which can change in any release. For your own checks, write a [rule](https://github.com/seppwc/fuchsia/blob/main/apps/docs/pages/docs/tools/team-rules.mdx) with `fuchsiajs/rules`.

The CLI, the compiler, and the TypeScript plugin now need exactly the same version of `fuchsiajs`.
