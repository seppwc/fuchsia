# `@fuchsiajs/opentelemetry`

Traces and metrics for FuchsiaJS, with [OpenTelemetry](https://opentelemetry.io).

> **Unreleased.**

```ts
import { observeWithOpenTelemetry } from "@fuchsiajs/opentelemetry";
import { app } from "fuchsiajs";

export const orderDesk = app({
  contexts: new URL("./contexts", import.meta.url),
  observe: observeWithOpenTelemetry(),
});
```

It only reports. It does nothing until an OpenTelemetry SDK collects and sends the data. The quickest way is OpenTelemetry's own package, which needs no code:

```bash
npm install @opentelemetry/api @opentelemetry/auto-instrumentations-node

OTEL_SERVICE_NAME=order-desk \
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318 \
node --import @opentelemetry/auto-instrumentations-node/register dist/server.js
```

To see the spans in your terminal instead, set `OTEL_TRACES_EXPORTER=console`.

## Spans

Every operation, page, subscriber, and saga step has a span, named `<context>.<name>`. What its adapters do is inside it, if their client is instrumented.

| Attribute | Value |
| --- | --- |
| `fuchsia.kind` | `operation`, `page`, `subscriber`, or `saga` |
| `fuchsia.name` | `<context>.<name>` |
| `fuchsia.outcome` | `ok`, or the name of the error |
| `fuchsia.request_id` | The same for a command and everything that it causes |
| `fuchsia.event`, `fuchsia.step`, `fuchsia.attempt` | For subscribers and sagas, where they apply |

- **Only thrown errors mark a span as failed.** A refusal such as `forbidden`, or an error that you declared, is an answer, and only shows in `fuchsia.outcome`.
- **A span continues the trace of the caller**, from the `traceparent` header.
- **With an outbox, subscribers and sagas start a new trace**, because they can run much later, in another process. Find them with `fuchsia.request_id`.

## Metrics

`fuchsia.activity.duration` is a histogram in seconds, with `fuchsia.kind`, `fuchsia.name`, and `fuchsia.outcome`. Its count tells how often something ran.

This package has only ES modules.

See [Logs, metrics, and traces](../../apps/docs/pages/docs/core/server.mdx#logs-metrics-and-traces) for the option `observe`.
