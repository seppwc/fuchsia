---
"fuchsiajs": minor
---

**Breaking:** `fuchsiajs` and `fuchsiajs/runtime` no longer export 108 types that nobody needed to import, such as `CommandConfig` and `GuardDenyFn`. You can still write the declarations of an app that uses them. If you miss one, derive it from the function, as in `Parameters<typeof createCookieSession>[0]`, or open an issue.
