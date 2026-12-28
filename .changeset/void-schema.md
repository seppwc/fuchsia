---
"fuchsiajs": minor
"@fuchsiajs/cli": minor
---

Declare errors that carry no data with `t.void()`, and return them as `fail.orderNotFound()`. It replaces `t.object({})` with `fail.orderNotFound({})`, which also accepted data and dropped it. The failure has no `data` in JSON, and `fuchsia rpc-types` writes it as `undefined`.
