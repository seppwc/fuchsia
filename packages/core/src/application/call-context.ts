import { randomUUID } from "node:crypto";

/** What a call is part of, and how long its result is of use. */
export interface CallContext {
  /** The same for a command and for the subscribers and sagas that it causes. */
  readonly requestId: string;
  /** Aborts when the client disconnects or the `deadline` passes. */
  readonly signal: AbortSignal;
  /** Absent if there is no time limit. */
  readonly deadline?: Date;
}

function neverAborts(): AbortSignal {
  return new AbortController().signal;
}

export function createCallContext({
  requestId = randomUUID(),
  signal = neverAborts(),
  deadline,
}: Partial<CallContext>): CallContext {
  return { requestId, signal, ...(deadline ? { deadline } : {}) };
}

/** Starts a call whose signal also aborts after `timeoutMs`. */
export function startTimedCall(
  { requestId, signal }: Partial<Pick<CallContext, "requestId" | "signal">>,
  timeoutMs: number,
): CallContext {
  const timeout = AbortSignal.timeout(timeoutMs);
  return createCallContext({
    requestId,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    deadline: new Date(Date.now() + timeoutMs),
  });
}
