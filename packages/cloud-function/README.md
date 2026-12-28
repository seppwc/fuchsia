# `@fuchsiajs/cloud-function`

Runs a FuchsiaJS app, or part of it, as an HTTP function on Google Cloud.

> **Unreleased.**

```ts
// src/functions.ts
import { cloudFunction } from "@fuchsiajs/cloud-function";
import { application } from "./app.ts";

export const billing = cloudFunction(application, { only: ["billing"] });
```

- `cloudFunction(app)` — serves the whole app
- `cloudFunction(app, { only })` — serves only these contexts, such as `billing`, and single operations or pages, such as `billing.issueInvoice`. Policies of other contexts still run

It stores events in an `outbox`, but never runs a relay.

See [Google Cloud Functions](../../apps/docs/pages/docs/core/cloud-function.mdx).
