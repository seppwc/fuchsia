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

- **"Try it out" calls the real app.** With a cookie session, it acts as the user who is signed in. There is no button to enter a token.
- **It loads nothing from other sites.** The package contains the files of Swagger UI 5.36.0, without the analytics that installing `swagger-ui-dist` runs.

This package has only ES modules. Swagger UI is licensed under [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0). Its license and notice are in `dist/assets/`.

See [Swagger UI](../../apps/docs/pages/docs/core/server.mdx#swagger-ui).
