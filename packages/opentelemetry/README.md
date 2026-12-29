# `@fuchsiajs/opentelemetry`

Traces and metrics for FuchsiaJS, with [OpenTelemetry](https://opentelemetry.io).

> **Unreleased.**

```ts
import { openTelemetryTracing } from "@fuchsiajs/opentelemetry";
import { app } from "fuchsiajs";

export const orderDesk = app({
  contexts: new URL("./contexts", import.meta.url),
  tracing: openTelemetryTracing(),
});
```

Every operation, page, subscriber, and saga step gets a span, with what its adapters do inside it, and its duration is recorded as a metric.

It has no options, and does nothing until an OpenTelemetry SDK is loaded. [OpenTelemetry](../../apps/docs/pages/docs/core/opentelemetry.mdx) in the documentation explains how to load and configure one, how to add your own attributes, and what is recorded.

This package has only ES modules.
