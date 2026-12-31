import {
  context,
  metrics,
  propagation,
  SpanKind,
  SpanStatusCode,
  trace,
  type Attributes,
  type Context,
  type Histogram,
  type Span,
} from "@opentelemetry/api";
import type { Activity, ActivityResult, Tracing } from "fuchsiajs/runtime";

const INSTRUMENTATION_NAME = "@fuchsiajs/opentelemetry";
const MILLISECONDS_PER_SECOND = 1_000;

/** The boundaries that OpenTelemetry advises for durations in seconds. */
const DURATION_BUCKETS = [
  0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10,
];

function createDurationHistogram(): Histogram {
  return metrics.getMeter(INSTRUMENTATION_NAME).createHistogram("fuchsia.activity.duration", {
    description: "How long operations, pages, subscribers, and saga steps take",
    unit: "s",
    advice: { explicitBucketBoundaries: DURATION_BUCKETS },
  });
}

function spanAttributesOf({ kind, name, requestId, event, step, attempt }: Activity): Attributes {
  return {
    "fuchsia.kind": kind,
    "fuchsia.name": name,
    "fuchsia.request_id": requestId,
    "fuchsia.event": event,
    "fuchsia.step": step,
    "fuchsia.attempt": attempt,
  };
}

/** Continues the trace of the caller, unless something has already done so, such as the instrumentation of `node:http`. */
function parentOf({ headers }: Activity): { readonly parent: Context; readonly kind: SpanKind } {
  const active = context.active();
  return headers && !trace.getSpan(active)
    ? { parent: propagation.extract(active, headers), kind: SpanKind.SERVER }
    : { parent: active, kind: SpanKind.INTERNAL };
}

/** Refusals and declared errors are answers. Only what was thrown is a failure of the app. */
function recordResult(span: Span, { outcome, thrown }: ActivityResult): void {
  span.setAttribute("fuchsia.outcome", outcome);
  if (thrown === undefined) {
    return;
  }
  const exception = thrown instanceof Error ? thrown : String(thrown);
  span.recordException(exception);
  span.setStatus({ code: SpanStatusCode.ERROR, message: String(exception) });
}

/**
 * Creates a span and records the duration of everything that an app runs, for
 * `app({ tracing })`. It does nothing until an OpenTelemetry SDK is registered.
 */
export function openTelemetryTracing(): Tracing {
  const tracer = trace.getTracer(INSTRUMENTATION_NAME);
  let duration: Histogram | undefined;

  return async (activity, run) => {
    const { parent, kind } = parentOf(activity);
    const options = { kind, attributes: spanAttributesOf(activity) };
    await tracer.startActiveSpan(activity.name, options, parent, async (span) => {
      const result = await run();
      recordResult(span, result);
      span.end();

      // Not created earlier, because a meter from before the SDK is registered never works.
      duration ??= createDurationHistogram();
      duration.record(result.durationMs / MILLISECONDS_PER_SECOND, {
        "fuchsia.kind": activity.kind,
        "fuchsia.name": activity.name,
        "fuchsia.outcome": result.outcome,
      });
    });
  };
}
