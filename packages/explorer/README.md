# `@fuchsiajs/explorer`

A small page that shows the operations of a FuchsiaJS app, and lets you call them from the browser. It has no dependencies.

```ts
import { explorer } from "@fuchsiajs/explorer";
import { app } from "fuchsiajs";

export const billing = app({
  contexts: new URL("./contexts", import.meta.url),
  openapi: { access: "public", ui: explorer() },
});
```

Open `/openapi`. It has the same `access` as `/openapi.json`.

- **It shows** the input, output, and declared errors of every command and query, with their limits. Each context has a tab.
- **It calls the real app.** With a cookie session, it acts as the user who is signed in. If your app needs a token, enter one. It is forgotten when you leave the page.
- **It loads nothing from other sites.**

It only reads the OpenAPI document of a FuchsiaJS app. For [Swagger UI](https://swagger.io/tools/swagger-ui/), use [`@fuchsiajs/swagger`](../swagger/README.md).

This package has only ES modules.

See [A page for your operations](../../apps/docs/pages/docs/core/server.mdx#a-page-for-your-operations).
