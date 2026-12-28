# `@fuchsiajs/aws-lambda`

Runs a FuchsiaJS app, or part of it, on AWS Lambda.

> **Unreleased.**

```ts
// src/lambda/billing.ts
import { lambda } from "@fuchsiajs/aws-lambda";
import { application } from "../app.ts";
import { issueInvoice } from "../contexts/billing/operations/issue-invoice.op.ts";
import { emailInvoice } from "../contexts/notifications/policies/email-invoice.policy.ts";

export const handler = lambda(application, {
  operations: { "billing.issueInvoice": issueInvoice },
  policies: { "notifications.emailInvoice": emailInvoice },
});
```

- `lambda(app)` — serves the whole app
- `lambda(app, { operations, policies, pages? })` — serves only these. List every policy that reacts to their events, because a missing one is not reported
- `lambda(app, { pages })` — serves only these pages

It accepts payload format 2.0, from function URLs and API Gateway HTTP APIs. It stores events in an `outbox`, but never runs a relay.

See [AWS Lambda](../../apps/docs/pages/docs/core/lambda.mdx).
