# `@fuchsiajs/lambda`

Runs a FuchsiaJS app, or part of it, on AWS Lambda.

> **Unreleased.**

```ts
// src/lambda/billing.ts
import { lambda } from "@fuchsiajs/lambda";
import { application } from "../app.ts";

export const handler = lambda(application, { contexts: ["billing"] });
```

- `lambda(app)` — serves the whole app
- `lambda(app, { contexts, operations, pages })` — serves only these contexts, such as `billing`, and single operations and pages, such as `billing.issueInvoice`. Subscribers of other contexts still run

It accepts payload format 2.0, from function URLs and API Gateway HTTP APIs. It stores events in an `outbox`, but never runs a relay.

See [AWS Lambda](../../apps/docs/pages/docs/core/lambda.mdx).
