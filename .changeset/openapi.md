---
"onaceajs": minor
"@onacea/cli": minor
---

Describe your operations as OpenAPI 3.1, for documentation, clients in other languages, and API tools.

- **Breaking:** `app({ openapi: { access } })` serves `/openapi.json`. It replaces `app({ schema })` and `/schema`. It is off by default. Its title and version come from `package.json`, unless you set `name` and `version` next to `access`.
- **Breaking:** `buildOpenApiDocument(operations, { name, version })` replaces `buildSchemaDocument(operations)`.
- **Breaking:** `onacea openapi` replaces `onacea schema`. It prints the document without running the app.
- **Breaking:** `onacea rpc-types --url` takes the URL of `/openapi.json`. The generated client is the same.
- The `onacea_schema` tool of `onacea mcp` returns the operations in a shorter form.
- A page outside contexts can be named `schema`.
