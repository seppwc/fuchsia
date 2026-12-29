import type { EntryPointCall } from "./entry-point";

/** Something that an app runs: an operation, a page, or one attempt at a delivery. */
export interface Activity {
  readonly kind: "operation" | "page" | "subscriber" | "saga";
  /** `<context>.<name>` */
  readonly name: string;
  /** The same for a command and for the subscribers and sagas that it causes. */
  readonly requestId: string;
  /** The request headers, for operations and pages. */
  readonly headers?: EntryPointCall["headers"];
  /** The type of the event, for subscribers and sagas. A saga also sends events to itself. */
  readonly event?: string;
  /** The step of a saga that runs, is undone, or timed out. */
  readonly step?: string;
  /** `1` for the first attempt, for subscribers and sagas in an outbox. */
  readonly attempt?: number;
}

export interface ActivityResult {
  /** `ok`, or the name of the error. It is `internal` if something was thrown. */
  readonly outcome: string;
  readonly durationMs: number;
  /** What was thrown, if anything. */
  readonly thrown?: unknown;
}

/** Receives everything that an app ran, for example to log it. Nothing waits for it. */
export type OnActivity = (activity: Activity & ActivityResult) => Promise<void> | void;

/**
 * Connects a tool that has to be active while something runs, such as OpenTelemetry. It
 * must await `run`, which does the work and never rejects. The response waits for it.
 */
export type Tracing = (
  activity: Activity,
  run: () => Promise<ActivityResult>,
) => Promise<void> | void;

export interface ActivityHooks {
  /** Called after everything that runs, with its outcome and duration. */
  readonly onActivity?: OnActivity;
  /** Wraps everything that runs. See `@fuchsiajs/opentelemetry`. */
  readonly tracing?: Tracing;
}

export function outcomeOf(
  result: { readonly ok: true } | { readonly ok: false; readonly error: string },
): string {
  return result.ok ? "ok" : result.error;
}

/**
 * Does `work` and tells the hooks about it, and settles as `work` does. Hooks that throw,
 * or tracing that does not call `run`, change nothing about the work.
 */
export async function runActivity<T>(
  { onActivity, tracing }: ActivityHooks,
  /** Receives what the hooks themselves throw. */
  reportError: (error: unknown) => void,
  activity: Activity,
  work: () => Promise<T>,
  describeOutcome: (value: T) => string,
): Promise<T> {
  if (!onActivity && !tracing) {
    return work();
  }
  const notify = async (result: ActivityResult): Promise<void> => {
    try {
      await onActivity?.({ ...activity, ...result });
    } catch (error) {
      reportError(error);
    }
  };
  let working: Promise<T> | undefined;
  const workAndMeasure = async (): Promise<ActivityResult> => {
    const startedAt = performance.now();
    working = work();
    const settled = await working.then(
      (value) => ({ outcome: describeOutcome(value) }),
      (thrown: unknown) => ({ outcome: "internal", thrown }),
    );
    const result = { ...settled, durationMs: performance.now() - startedAt };
    void notify(result);
    return result;
  };
  let measuring: Promise<ActivityResult> | undefined;
  const run = () => (measuring ??= workAndMeasure());

  try {
    await tracing?.(activity, run);
  } catch (error) {
    reportError(error);
  }
  await run();
  return working!;
}
