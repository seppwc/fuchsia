import type { IncomingMessage } from "node:http";
import type { OperationDefinition } from "../../application/operations/operation";
import { CSRF_FIELD } from "../../application/pages/page";
import { parseSearchParamsInput } from "./query-input";

interface RpcInput {
  readonly input: unknown;
  readonly csrfToken?: string;
}

export function readIdempotencyKey(req: IncomingMessage): string | undefined {
  const header = req.headers["idempotency-key"];
  return Array.isArray(header) ? header.join(", ") : header;
}

export function parseForm(
  body: string,
  operation: OperationDefinition,
): RpcInput {
  const params = new URLSearchParams(body);
  return {
    input: parseSearchParamsInput(
      params,
      operation.input.toIr(),
      new Set([CSRF_FIELD]),
    ),
    csrfToken: params.get(CSRF_FIELD) ?? undefined,
  };
}

/** Returns `null` for malformed JSON. Empty text is an empty input. */
export function parseJson(text: string): RpcInput | null {
  if (text.trim() === "") {
    return { input: {} };
  }
  try {
    return { input: JSON.parse(text) as unknown };
  } catch {
    return null;
  }
}

export function isFormUrlEncoded(contentType: string | undefined): boolean {
  if (!contentType) {
    return false;
  }
  return contentType.toLowerCase().split(";")[0]?.trim() === "application/x-www-form-urlencoded";
}
