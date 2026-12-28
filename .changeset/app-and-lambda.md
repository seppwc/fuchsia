---
"fuchsiajs": minor
"@fuchsiajs/lambda": minor
"@fuchsiajs/cloud-function": minor
"@fuchsiajs/compiler": minor
"@fuchsiajs/cli": minor
---

Run one app as a server and on AWS Lambda or Google Cloud Functions.

- **Breaking:** `app(options)` describes an application, and `serve(app, { port, hostname })` starts it. `serve()` no longer takes the options of the app.
- Adds `@fuchsiajs/lambda`. `lambda(app)` serves a whole app from one function, and `lambda(app, { contexts: ["billing"], operations: ["reports.exportReport"] })` serves some of its contexts and operations.
- Adds `@fuchsiajs/cloud-function`. `cloudFunction(app)` does the same for HTTP functions on Google Cloud.
- `createRequestHandler(app)` answers requests without a server, for other runtimes.
- **Breaking:** the contexts directory is a `file:` URL, such as `new URL("./contexts", import.meta.url)`, and no longer a string.
- **Breaking:** `fuchsia dev` and `fuchsia build` start from `src/server.ts`. `src/app.ts` only describes the app. `fuchsia new app` creates both. Start the built app with `node dist/server.js`. Delete an earlier `dist/` once, because the build does not replace a directory without `server.js`.
