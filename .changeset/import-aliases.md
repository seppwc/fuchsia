---
"fuchsiajs": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

**Breaking:** `fuchsia check` limits relative imports in `src/`, except in tests, with the new rule `import-paths`. They may go up one folder at most, and may not leave their context. Import other files with the new aliases: `@/` is `src/contexts/`, and `~/` is `src/`. For example, `"../../../access/roles.ts"` becomes `"~/access/roles.ts"`, and `"../../tickets/events.ts"` becomes `"@/tickets/events.ts"`.

The name of a context is enough for its `index.ts`: `import { Tickets } from "@/tickets"`. The rule rejects `"@/tickets/index.ts"`.

Add `"paths": { "@/*": ["./src/contexts/*"], "~/*": ["./src/*"] }` to the `compilerOptions` in `tsconfig.json`. `fuchsia dev`, `check`, `openapi`, and `build` resolve the aliases. To run a file yourself, use `node --import @fuchsiajs/cli/aliases <file>`.
