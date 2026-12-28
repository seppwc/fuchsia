---
"fuchsiajs": minor
---

Let other sites call operations from a browser, with `app({ cors: { origins: ["https://app.example.com"] } })`. Use `origins: "*"` to allow every site. It only applies to `/rpc/`, and does not allow cookies.
