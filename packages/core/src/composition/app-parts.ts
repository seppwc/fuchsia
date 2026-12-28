import type { LoadedContexts } from "../node/context-loader";

export interface AppParts {
  /**
   * What to serve: contexts, such as `billing`, and single operations or pages,
   * such as `billing.issueInvoice`, all in camelCase.
   */
  readonly only: readonly string[];
}

/** The definitions that have a URL. */
export type ServedDefinitions = Pick<LoadedContexts, "operations" | "pages">;

function isPartOf(name: string, part: string): boolean {
  return name === part || name.startsWith(`${part}.`);
}

function pick<T>(
  definitions: Readonly<Record<string, T>>,
  parts: readonly string[],
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(definitions).filter(([name]) => parts.some((part) => isPartOf(name, part))),
  );
}

export function selectParts(
  { operations, pages }: LoadedContexts,
  { only }: AppParts,
): ServedDefinitions {
  const names = [...Object.keys(operations), ...Object.keys(pages)];
  for (const part of only) {
    if (!names.some((name) => isPartOf(name, part))) {
      throw new Error(`"${part}" is not a context, operation, or page of the app.`);
    }
  }
  return { operations: pick(operations, only), pages: pick(pages, only) };
}
