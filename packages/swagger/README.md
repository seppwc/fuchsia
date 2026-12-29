# `@fuchsiajs/swagger`

Shows the operations of a FuchsiaJS app with [Swagger UI](https://swagger.io/tools/swagger-ui/), and lets you call them from the browser.

```ts
import { swaggerUi } from "@fuchsiajs/swagger";
import { app } from "fuchsiajs";

export const billing = app({
  contexts: new URL("./contexts", import.meta.url),
  openapi: { access: "public", ui: swaggerUi() },
});
```

Open `/openapi`. It has the same `access` as `/openapi.json`.

- **"Try it out" calls the real app.** With a cookie session, it acts as the user who is signed in. There is no button to enter a token, which [`@fuchsiajs/api-explorer`](../api-explorer/README.md) has.
- **It loads nothing from other sites.** The files come from `swagger-ui-dist`, which you can update with `npm update swagger-ui-dist`.
- **Installing `swagger-ui-dist` reports the installation** to an analytics service. Set `SCARF_ANALYTICS=false` to turn that off.

This package has only ES modules.

See [A page for your operations](../../apps/docs/pages/docs/core/server.mdx#a-page-for-your-operations).
