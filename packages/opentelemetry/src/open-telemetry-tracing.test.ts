import { context, metrics, propagation, SpanKind, SpanStatusCode, trace } from "@opentelemetry/api";
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from "@opentelemetry/sdk-metrics";
import {
  InMemorySpanExporter,
  NodeTracerProvider,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-node";
import { adapter, app, command, createRequestHandler, readPort, t } from "fuchsiajs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openTelemetryTracing } from "./index";

const TRACE_ID = "0af7651916cd43dd8448eb211c80319c";
const CALLER_SPAN_ID = "b7ad6b7169203331";

const Stock = readPort<{ check(id: string): Promise<void> }>("Stock");

const placeOrder = command({
  access: "public",
  schema: {
    input: t.object({ id: t.string() }),
    output: t.object({ id: t.string() }),
    errors: { soldOut: t.void() },
  },
  uses: { stock: Stock },
  async run({ input, uses, ok, fail }) {
    if (input.id === "sold-out") return fail.soldOut();
    await uses.stock.check(input.id);
    return ok(input);
  },
  examples: [{ name: "refuses", input: { id: "sold-out" }, expect: { error: "soldOut" } }],
});

describe("openTelemetryTracing", () => {
  const spans = new InMemorySpanExporter();
  let recordedMetrics: InMemoryMetricExporter;
  let metricReader: PeriodicExportingMetricReader;

  beforeEach(() => {
    new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(spans)] }).register();
    recordedMetrics = new InMemoryMetricExporter(AggregationTemporality.DELTA);
    metricReader = new PeriodicExportingMetricReader({ exporter: recordedMetrics });
  });

  afterEach(async () => {
    await metricReader.shutdown();
    spans.reset();
    [trace, metrics, context, propagation].forEach((api) => api.disable());
  });

  it("creates a span for an operation, with the spans of adapters inside", async () => {
    await placeOrderOf("ord_1");

    const [query, operation] = spans.getFinishedSpans();
    expect(query!.name).toBe("SELECT stock");
    expect(query!.parentSpanContext?.spanId).toBe(operation!.spanContext().spanId);
    expect(operation).toMatchObject({
      name: "orders.placeOrder",
      status: { code: SpanStatusCode.UNSET },
      attributes: {
        "fuchsia.kind": "operation",
        "fuchsia.name": "orders.placeOrder",
        "fuchsia.request_id": "req_1",
        "fuchsia.outcome": "ok",
      },
    });
  });

  it("continues the trace of the caller", async () => {
    await placeOrderOf("ord_1", { traceparent: `00-${TRACE_ID}-${CALLER_SPAN_ID}-01` });

    const operation = spans.getFinishedSpans().at(-1)!;
    expect(operation.spanContext().traceId).toBe(TRACE_ID);
    expect(operation.parentSpanContext?.spanId).toBe(CALLER_SPAN_ID);
    expect(operation.kind).toBe(SpanKind.SERVER);
  });

  it("prefers a span that is already active over the headers", async () => {
    await trace.getTracer("http").startActiveSpan("POST", async (request) => {
      await placeOrderOf("ord_1", { traceparent: `00-${TRACE_ID}-${CALLER_SPAN_ID}-01` });
      request.end();
    });

    const [, operation, request] = spans.getFinishedSpans();
    expect(operation!.parentSpanContext?.spanId).toBe(request!.spanContext().spanId);
    expect(operation!.kind).toBe(SpanKind.INTERNAL);
  });

  it("marks a span as failed when something was thrown", async () => {
    await placeOrderOf("broken");

    const operation = spans.getFinishedSpans().at(-1)!;
    expect(operation.status).toEqual({ code: SpanStatusCode.ERROR, message: "Error: disk full" });
    expect(operation.attributes["fuchsia.outcome"]).toBe("internal");
    expect(operation.events).toMatchObject([
      { name: "exception", attributes: { "exception.message": "disk full" } },
    ]);
  });

  it("does not mark a span as failed for a declared error", async () => {
    await placeOrderOf("sold-out");

    const operation = spans.getFinishedSpans().at(-1)!;
    expect(operation.status).toEqual({ code: SpanStatusCode.UNSET });
    expect(operation.attributes["fuchsia.outcome"]).toBe("soldOut");
  });

  it("can be wrapped to add attributes to a span", async () => {
    const openTelemetry = openTelemetryTracing();

    await placeOrderOf("ord_1", { "x-tenant": "acme" }, (activity, run) =>
      openTelemetry(activity, () => {
        trace.getActiveSpan()?.setAttribute("tenant", activity.headers?.["x-tenant"] ?? "none");
        return run();
      }),
    );

    expect(spans.getFinishedSpans().at(-1)!.attributes["tenant"]).toBe("acme");
  });

  it("records durations, also when the SDK starts after the app is described", async () => {
    const tracing = openTelemetryTracing();
    metrics.setGlobalMeterProvider(new MeterProvider({ readers: [metricReader] }));

    await placeOrderOf("ord_1", {}, tracing);
    await metricReader.forceFlush();

    const [histogram] = recordedMetrics.getMetrics()[0]!.scopeMetrics[0]!.metrics;
    expect(histogram).toMatchObject({
      descriptor: { name: "fuchsia.activity.duration", unit: "s" },
      dataPoints: [
        {
          value: { count: 1 },
          attributes: {
            "fuchsia.kind": "operation",
            "fuchsia.name": "orders.placeOrder",
            "fuchsia.outcome": "ok",
          },
        },
      ],
    });
  });

  async function placeOrderOf(
    id: string,
    headers: Record<string, string> = {},
    tracing = openTelemetryTracing(),
  ): Promise<void> {
    const stock = adapter(Stock, {
      async check(checkedId) {
        trace.getTracer("database").startSpan("SELECT stock").end();
        if (checkedId === "broken") throw new Error("disk full");
      },
    });
    const handle = await createRequestHandler(
      app({
        contexts: { operations: { "orders.placeOrder": placeOrder } },
        adapters: [stock],
        tracing,
        onError: () => undefined,
      }),
    );
    await handle({
      method: "POST",
      target: "/rpc/orders.placeOrder",
      headers: { "x-request-id": "req_1", ...headers },
      body: Buffer.from(JSON.stringify({ id })),
    });
  }
});
