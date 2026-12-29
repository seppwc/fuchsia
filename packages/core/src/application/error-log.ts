/**
 * Writes an error to stderr, for apps without `onError`. It leaves out the input and
 * headers, which can contain secrets.
 */
export function logError(
  error: unknown,
  { name, requestId }: { readonly name: string; readonly requestId?: string },
): void {
  const request = requestId === undefined ? "" : ` (request ${requestId})`;
  console.error(`[fuchsia] ${name || "HTTP request"} failed${request}:`, error);
}
