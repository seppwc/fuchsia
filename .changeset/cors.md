---
"fuchsiajs": minor
---

Let other sites call operations from a browser, with `app({ cors: { origins: ["https://app.example.com"] } })`. It only applies to `/rpc/`, and does not allow cookies.
