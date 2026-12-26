import type { SchemaDocument } from "fuchsiajs";
import { parseSchemaDocument } from "./schema-document-parser";

/** What to do about a response status, for those with a likely cause. */
const STATUS_HINTS: Readonly<Record<number, string>> = {
  401: ' Pass credentials with --header "<name>: <value>".',
  403: " These credentials may not read the schema.",
  404: " Turn the endpoint on with serve({ schema: { access } }).",
};

function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  return error.cause instanceof Error ? error.cause.message : error.message;
}

/** Reads the document that `serve({ schema })` publishes at `/schema`. */
export async function requestSchemaDocument(
  url: string,
  headers: Readonly<Record<string, string>>,
): Promise<SchemaDocument> {
  const response = await fetch(url, { headers }).catch((error: unknown) => {
    throw new Error(`Could not request "${url}": ${describeError(error)}`, {
      cause: error,
    });
  });
  if (!response.ok) {
    const hint = STATUS_HINTS[response.status] ?? "";
    throw new Error(`"${url}" answered with status ${response.status}.${hint}`);
  }
  const body: unknown = await response.json().catch((error: unknown) => {
    throw new Error(`"${url}" did not answer with JSON.`, { cause: error });
  });
  return parseSchemaDocument(body);
}
