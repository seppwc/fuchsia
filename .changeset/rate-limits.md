---
"fuchsiajs": minor
"@fuchsiajs/lambda": minor
"@fuchsiajs/rpc-client": minor
---

Add the app option `rateLimit`, which decides whether a client has sent too many requests. Those get a `429` with a `retry-after` header and the error `rateLimited`, before the body is read. It receives the name of the operation or page, the headers, and the address of the client.
