---
"fuchsiajs": minor
"@fuchsiajs/lambda": minor
"@fuchsiajs/cloud-function": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Run one app as a server and on AWS Lambda or Google Cloud Functions.

- `app(options)` describes an application without starting it. `serve(app, { port, hostname })` starts it, and `serve(options)` still does both.
- Adds `@fuchsiajs/lambda`. `lambda(app)` serves a whole app from one function, and `lambda(app, { operations, policies, pages })` serves part of it.
- Adds `@fuchsiajs/cloud-function`. `cloudFunction(app)` does the same for HTTP functions on Google Cloud.
- `createRequestHandler(app)` answers requests without a server, for other runtimes.
- `contexts` accepts a `file:` URL.
- `fuchsia dev` and `fuchsia build` start from `src/server.ts` if there is one, and from `src/app.ts` otherwise. `fuchsia new app` creates both.
