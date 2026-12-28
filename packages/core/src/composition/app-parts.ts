import type { LoadedContexts } from "../node/context-loader";

/** What to serve. All names are in camelCase. */
export interface AppParts {
  /** Contexts to serve completely, such as `billing`. */
  readonly contexts?: readonly string[];
  /** Single operations, such as `billing.issueInvoice`. */
  readonly operations?: readonly string[];
  /** Single pages, such as `billing.invoice`. */
  readonly pages?: readonly string[];
}

/** The definitions that have a URL. */
export type ServedDefinitions = Pick<LoadedContexts, "operations" | "pages">;

function contextOf(name: string): string {
  return name.slice(0, name.indexOf("."));
}

function assertKnown(
  kind: "context" | "operation" | "page",
  names: readonly string[],
  known: readonly string[],
): void {
  const unknown = names.find((name) => !known.includes(name));
  if (unknown !== undefined) {
    throw new Error(`The app has no ${kind} "${unknown}" to serve.`);
  }
}

function pick<T>(
  definitions: Readonly<Record<string, T>>,
  contexts: readonly string[],
  names: readonly string[],
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(definitions).filter(
      ([name]) => contexts.includes(contextOf(name)) || names.includes(name),
    ),
  );
}

export function selectParts(
  app: LoadedContexts,
  { contexts = [], operations = [], pages = [] }: AppParts,
): ServedDefinitions {
  const operationNames = Object.keys(app.operations);
  const pageNames = Object.keys(app.pages);
  assertKnown("context", contexts, [...operationNames, ...pageNames].map(contextOf));
  assertKnown("operation", operations, operationNames);
  assertKnown("page", pages, pageNames);
  return {
    operations: pick(app.operations, contexts, operations),
    pages: pick(app.pages, contexts, pages),
  };
}
