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

/**
 * Wraps everything that an app runs, for example to measure it. Call `run` once, and
 * await it. It never rejects. The response waits until `observe` has finished.
 */
export type Observe = (
  activity: Activity,
  run: () => Promise<ActivityResult>,
) => Promise<void> | void;

export function outcomeOf(
  result: { readonly ok: true } | { readonly ok: false; readonly error: string },
): string {
  return result.ok ? "ok" : result.error;
}

/**
 * Does `work` inside `observe`, and settles as it does. An observer that throws, or that
 * does not call `run`, changes nothing about the work.
 */
export async function observeWork<T>(
  { observe, reportError }: {
    readonly observe: Observe | undefined;
    /** Receives what the observer itself throws. */
    readonly reportError: (error: unknown) => void;
  },
  activity: Activity,
  work: () => Promise<T>,
  describeOutcome: (value: T) => string,
): Promise<T> {
  if (!observe) {
    return work();
  }
  let working: Promise<T> | undefined;
  const workOnce = () => (working ??= work());
  const run = async (): Promise<ActivityResult> => {
    const startedAt = performance.now();
    try {
      const outcome = describeOutcome(await workOnce());
      return { outcome, durationMs: performance.now() - startedAt };
    } catch (thrown) {
      return { outcome: "internal", durationMs: performance.now() - startedAt, thrown };
    }
  };
  try {
    await observe(activity, run);
  } catch (error) {
    reportError(error);
  }
  return workOnce();
}
