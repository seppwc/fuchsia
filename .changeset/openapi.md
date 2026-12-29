---
"fuchsiajs": minor
"@fuchsiajs/cli": minor
---

Describe your operations as OpenAPI 3.1, for documentation, clients in other languages, and API tools.

- **Breaking:** `app({ openapi: { access } })` serves `/openapi.json`. It replaces `app({ schema })` and `/schema`. It is off by default.
- **Breaking:** `buildOpenApiDocument(operations)` replaces `buildSchemaDocument(operations)`.
- **Breaking:** `fuchsia openapi` replaces `fuchsia schema`. It prints the document without running the app.
- **Breaking:** `fuchsia rpc-types --url` takes the URL of `/openapi.json`. The generated client is the same.
- The `fuchsia_schema` tool of `fuchsia mcp` returns a TypeScript type, which is shorter than JSON.
- A page outside contexts can be named `schema`.
