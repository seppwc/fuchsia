---
"fuchsiajs": minor
"@fuchsiajs/aws-lambda": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Run one app as a server and on AWS Lambda.

- `app(options)` describes an application without starting it. `serve(app, { port, hostname })` starts it, and `serve(options)` still does both.
- Adds `@fuchsiajs/aws-lambda`. `lambda(app)` serves a whole app from one function, and `lambda(app, { operations, policies, pages })` serves part of it.
- `createRequestHandler(app)` answers requests without a server, for other runtimes.
- `contexts` accepts a `file:` URL.
- `fuchsia dev` and `fuchsia build` start from `src/server.ts` if there is one, and from `src/app.ts` otherwise. `fuchsia new app` creates both.
