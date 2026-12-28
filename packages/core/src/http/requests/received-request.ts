import {
  createCallContext,
  startTimedCall,
  type CallContext,
} from "../../application/call-context";
import { readHeader, type HttpRequest } from "../http-message";

export const REQUEST_ID_HEADER = "x-request-id";

/** Keeps line breaks and very long values out of logs. */
const SAFE_REQUEST_ID = /^[\w.-]{1,128}$/;

export interface ReceivedRequest extends HttpRequest {
  readonly context: CallContext;
}

/** Keeps the request ID of a proxy or client, and creates one if there is none. */
export function receiveRequest(
  request: HttpRequest,
  requestTimeoutMs: number | undefined,
): ReceivedRequest {
  const sentId = readHeader(request.headers, REQUEST_ID_HEADER);
  const caller = {
    requestId: sentId !== undefined && SAFE_REQUEST_ID.test(sentId) ? sentId : undefined,
    signal: request.signal,
  };
  const context =
    requestTimeoutMs === undefined
      ? createCallContext(caller)
      : startTimedCall(caller, requestTimeoutMs);
  return { ...request, context };
}
