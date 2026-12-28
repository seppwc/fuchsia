# `@fuchsiajs/cloud-function`

Runs a FuchsiaJS app, or part of it, as an HTTP function on Google Cloud.

> **Unreleased.**

```ts
// src/functions.ts
import { cloudFunction } from "@fuchsiajs/cloud-function";
import { application } from "./app.ts";
import { issueInvoice } from "./contexts/billing/operations/issue-invoice.op.ts";
import { emailInvoice } from "./contexts/notifications/policies/email-invoice.policy.ts";

export const billing = cloudFunction(application, {
  operations: { "billing.issueInvoice": issueInvoice },
  policies: { "notifications.emailInvoice": emailInvoice },
});
```

- `cloudFunction(app)` — serves the whole app
- `cloudFunction(app, { operations, policies, pages? })` — serves only these. List every policy that reacts to their events, because a missing one is not reported
- `cloudFunction(app, { pages })` — serves only these pages

It stores events in an `outbox`, but never runs a relay.

See [Google Cloud Functions](../../apps/docs/pages/docs/core/cloud-function.mdx).
