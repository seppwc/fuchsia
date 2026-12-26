---
"fuchsiajs": minor
"@fuchsiajs/cli": minor
"@fuchsiajs/rpc-client": minor
---

Sign in from the browser, and call operations from typed clients.

- `serve({ sessionCommands })` names the commands that start and end a cookie session.
- Templates add the CSRF token to forms that post to this site, and a `view` receives `{ csrfToken }`.
- `serve({ errorPage })` shows browsers a page instead of a JSON failure.
- Forms accept `errorRedirect`, and also redirect for `invalidInput` and `conflict`. A redirect can no longer leave the site.
- Queries are called with `GET` and a query string, unless they set `method: "POST"`. Input with nested objects, `t.nullable()`, or `t.union()` needs `POST`. The wrong method gets a `405`.
- `/schema` is off by default. Turn it on with `serve({ schema: { access } })`.
- Adds `t.string().min()` and `.max()`, `t.nullable()`, and `t.union()`.
- `HEAD` works wherever `GET` does, and a malformed request target gets a `400` or `404` instead of a `500`.
- Adds `@fuchsiajs/rpc-client` and `fuchsia new app`.
- Adds `fuchsia rpc-types --url <schema-url> --out <file>`, which requests `/schema` from a running app and generates a typed `createClient()`.
- `SessionStore` replaces the `SessionAuthReader` type.
