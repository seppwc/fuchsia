import type { Operation } from "./operation";

export interface Credentials {
  /** Of the cookie session. */
  readonly csrfToken?: string;
  /** Typed by the visitor. */
  readonly bearerToken: string;
}

export interface OperationRequest {
  readonly url: string;
  readonly init: RequestInit;
}

/** Arrays become repeated keys, as the server expects. */
function toQueryString(input: unknown): string {
  const params = new URLSearchParams();
  for (const [name, field] of Object.entries(input ?? {})) {
    for (const value of Array.isArray(field) ? field : [field]) {
      params.append(name, String(value));
    }
  }
  return params.size === 0 ? "" : `?${params}`;
}

/** Throws a `SyntaxError` if `inputText` is not JSON. */
export function createOperationRequest(
  { method, url }: Pick<Operation, "method" | "url">,
  inputText: string,
  { csrfToken, bearerToken }: Credentials,
): OperationRequest {
  const input: unknown = JSON.parse(inputText);
  const headers = {
    ...(bearerToken !== "" && { authorization: `Bearer ${bearerToken}` }),
    ...(csrfToken !== undefined && { "x-csrf-token": csrfToken }),
  };
  return method === "GET"
    ? { url: url + toQueryString(input), init: { method, headers } }
    : {
        url,
        init: {
          method,
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify(input),
        },
      };
}
