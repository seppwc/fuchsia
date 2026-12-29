---
"fuchsiajs": minor
"@fuchsiajs/cli": minor
---

**Breaking:** `command()` and `query()` take `input`, `output`, and `errors` in one `schema`, which is what callers of the operation see. Move the three fields of each operation into it. Pages, guards, and saga steps do not change.

```ts
export const getOrder = query({
  access: "public",
  schema: { input, output, errors: {} },
  // ...
});
```
