<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/onacea-logo-dark.svg" />
    <img src="./assets/onacea-logo.svg" alt="Onacea" width="360" />
  </picture>
</p>

> **Onacea is currently unreleased.** Its packages are not on npm yet.

A Node.js backend framework with strict boundaries, explicit capabilities, and compile-time checks.

## Why Onacea

- **Pure domain:** aggregates, value objects, and events have no I/O, clocks, or randomness.
- **Explicit ports:** an operation declares each thing it needs from outside the application. Queries, guards, and pages can only read.
- **Required access and examples:** every operation states who may call it, and has examples that run as tests.
- **No route tables:** `billing/operations/issue-invoice.op.ts` is served at `POST /rpc/billing.issueInvoice`.
- **Checked architecture:** `onacea check` enforces these rules, and every diagnostic includes a suggested `fix`.
- **Ready for coding agents:** `onacea mcp` lets an agent check its work, list your operations, and scaffold files through the Model Context Protocol.

## Example

An aggregate holds the business rule:

```ts
// src/contexts/billing/domain/invoice.ts
import { aggregate, t } from "onaceajs";

export const Invoice = aggregate("Invoice", {
  state: t.object({
    id: t.id("invoice"),
    status: t.enum(["draft", "issued"]),
  }),
  errors: {
    alreadyIssued: t.object({ invoiceId: t.id("invoice") }),
  },
  actions: {
    issue({ state, fail }) {
      if (state.status === "issued") {
        return fail.alreadyIssued({ invoiceId: state.id });
      }
      return { ...state, status: "issued" };
    },
  },
});
```

A port declares how it is loaded and saved:

```ts
// src/contexts/billing/ports/invoice-repository.ts
import { repository } from "onaceajs";
import { Invoice } from "../domain/invoice.ts";

export const InvoiceRepository = repository(Invoice);
```

A command coordinates the two:

```ts
// src/contexts/billing/operations/issue-invoice.op.ts
import { command, t, type Id } from "onaceajs";
import { Invoice } from "../domain/invoice.ts";
import { InvoiceRepository } from "../ports/invoice-repository.ts";

const invoiceId = "inv_1" as Id<"invoice">;

export const issueInvoice = command({
  access: "public",
  schema: {
    input: t.object({ invoiceId: t.id("invoice") }),
    output: t.object({ status: t.string() }),
    errors: {
      ...Invoice.errors.pick("alreadyIssued"),
      invoiceNotFound: t.void(),
    },
  },
  uses: { invoiceRepository: InvoiceRepository },
  async run({ input, uses, ok, fail }) {
    const invoice = await uses.invoiceRepository.get(input.invoiceId);
    if (!invoice) return fail.invoiceNotFound();

    const result = invoice.issue();
    if (!result.ok) return result;

    await uses.invoiceRepository.save(invoice);
    return ok({ status: invoice.state.status });
  },
  examples: [
    {
      name: "issues a draft invoice",
      input: { invoiceId },
      given: {
        invoiceRepository: { get: Invoice.create({ id: invoiceId, status: "draft" }) },
      },
      expect: {
        output: { status: "issued" },
        saved: { id: invoiceId, status: "issued" },
      },
    },
    {
      name: "rejects an invoice that was already issued",
      input: { invoiceId },
      given: {
        invoiceRepository: { get: Invoice.create({ id: invoiceId, status: "issued" }) },
      },
      expect: { error: "alreadyIssued", data: { invoiceId } },
    },
    {
      name: "reports an unknown invoice",
      input: { invoiceId },
      given: { invoiceRepository: { get: null } },
      expect: { error: "invoiceNotFound" },
    },
  ],
});
```

`onacea check` type-checks the project, enforces the architecture rules, and runs the examples in memory. To serve the command, add an adapter for the port, `src/app.ts`, and `src/server.ts`, as shown in [Getting Started](./apps/docs/pages/docs/getting-started.mdx).

## Packages

| Package | Description |
| --- | --- |
| [`onaceajs`](./packages/core/README.md) | Core runtime: schemas, domain primitives, operations, ports, pages, and the HTTP server |
| [`@onacea/compiler`](./packages/compiler/README.md) | Architecture checks and the project build |
| [`@onacea/cli`](./packages/cli/README.md) | The `onacea` command: `new`, `dev`, `check`, `build`, `openapi`, `rpc-types`, and `mcp` |
| [`@onacea/postgres`](./packages/postgres/README.md) | PostgreSQL transactions, an outbox for reliable events, idempotency keys, and a store for sagas |
| [`@onacea/mongo`](./packages/mongo/README.md) | The same for MongoDB |
| [`@onacea/lambda`](./packages/lambda/README.md) | Runs an app, or part of it, on AWS Lambda |
| [`@onacea/cloud-function`](./packages/cloud-function/README.md) | Runs an app, or part of it, on Google Cloud Functions |
| [`@onacea/jwt`](./packages/jwt/README.md) | Finds the actor of a request in a JSON Web Token |
| [`@onacea/opentelemetry`](./packages/opentelemetry/README.md) | Sends traces and metrics to OpenTelemetry |
| [`@onacea/swagger`](./packages/swagger/README.md) | Shows your operations with Swagger UI, and lets you try them |
| [`@onacea/explorer`](./packages/explorer/README.md) | The same with a small page made for Onacea |
| [`@onacea/typescript-plugin`](./packages/typescript-plugin/README.md) | Shows the problems that `onacea check` finds in your editor |
| [`@onacea/rpc-client`](./packages/rpc-client/README.md) | Typed client for calling operations from other TypeScript code |

## Documentation

- [Why Onacea](./apps/docs/pages/docs/why-onacea.mdx)
- [Core Concepts](./apps/docs/pages/docs/core-concepts.mdx)
- [Onacea & DDD](./apps/docs/pages/docs/onacea-and-ddd.mdx)
- [Getting Started](./apps/docs/pages/docs/getting-started.mdx)
- [Tutorials](./apps/docs/pages/docs/tutorials/index.mdx)
- [Building Blocks](./apps/docs/pages/docs/building-blocks/index.mdx)
- HTTP: [App & Server](./apps/docs/pages/docs/http/server.mdx), [Forms & Error Pages](./apps/docs/pages/docs/http/forms.mdx), [Transactions & Idempotency](./apps/docs/pages/docs/http/transactions.mdx), [OpenAPI](./apps/docs/pages/docs/http/openapi.mdx), [Typed Client](./apps/docs/pages/docs/http/typed-client.mdx)
- Security: [Authentication](./apps/docs/pages/docs/security/authentication.mdx), [Sessions & Sign-in](./apps/docs/pages/docs/security/sessions.mdx), [CORS & Security Headers](./apps/docs/pages/docs/security/cors-and-headers.mdx), [Rate Limits](./apps/docs/pages/docs/security/rate-limits.mdx)
- Production: [Logs & Request IDs](./apps/docs/pages/docs/production/logs.mdx), [Health Checks & Shutdown](./apps/docs/pages/docs/production/health.mdx), [OpenTelemetry](./apps/docs/pages/docs/production/opentelemetry.mdx), [AWS Lambda](./apps/docs/pages/docs/production/lambda.mdx), [Google Cloud Functions](./apps/docs/pages/docs/production/cloud-function.mdx)
- [Testing](./apps/docs/pages/docs/testing.mdx)
- Tools: [CLI](./apps/docs/pages/docs/tools/cli.mdx), [Architecture Rules](./apps/docs/pages/docs/tools/architecture-rules.mdx), [Rules of Your Team](./apps/docs/pages/docs/tools/team-rules.mdx), [Coding Agents](./apps/docs/pages/docs/tools/coding-agents.mdx)
- [Stability](./STABILITY.md)

The [Support Desk example](./examples/support-desk/README.md) is a complete app with pages, sign-in, and a database that you can run from a local checkout.

To read the documentation as a site, run `pnpm --filter docs dev` in a local checkout after `pnpm install`.

## Development

Requires Node.js `>=22.18` and pnpm.

```bash
git clone https://github.com/seppwc/onacea.git
cd onacea
pnpm install
pnpm build
pnpm test
pnpm lint
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) and the [AI policy](./AI_POLICY.md) before opening a pull request, and [SECURITY.md](./SECURITY.md) to report a vulnerability.

## License

[MIT](./LICENSE)
