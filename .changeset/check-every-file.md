---
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

**Breaking:** `fuchsia check` no longer skips code that could escape its rules:

- A JavaScript file in `src/contexts/`, `src/pages/`, or `src/shared/` is rejected, unless `allowJs` makes it part of the TypeScript project. Before, only operations, pages, subscribers, and sagas were.
- `// @ts-nocheck` is rejected in those folders and in `src/access/roles.ts`, except in tests. `noCheck` in `tsconfig.json` has no effect on the check.
- Only `adapters/` may import a file outside the project by a relative path.
- `src/access/roles.ts` must not contain functions or classes, or use globals such as `fetch` and `process`.
- A file with `node_modules` in its name, such as `node_modules-helper.ts`, is checked like any other.
