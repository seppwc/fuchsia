---
"fuchsiajs": minor
"@fuchsiajs/cli": minor
---

Describe more inputs with `t`.

- `t.number()`, `t.literal(value)`, and `t.record(value)`.
- `.max(n)` on `t.int()`.
- `t.string().format("email")`, `.format("uuid")`, and `.pattern(regex, message?)`.
- `t.discriminatedUnion(key, options)` reports what is wrong with the option that the input selects, where `t.union()` can only say that no option matched.

`GET /openapi.json`, `fuchsia rpc-types`, and the conversion of query strings and forms support them.
