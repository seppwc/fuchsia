import { ContextLayout, SiteLayout, type ContextLayer } from "fuchsiajs/internal";
import type ts from "typescript";
import type { RuleContext } from "../../program";

/** `adapters/` may reach anything. The rules no-domain-io and port-declaration check the rest. */
const LAYERS_WITH_OTHER_LIMITS: ReadonlySet<ContextLayer> = new Set([
  "adapters",
  "domain",
  "ports",
  "schemas",
  "index",
]);

/** A place that reaches the outside of the application only through ports. */
export interface LimitedPlace {
  readonly name: string;
  readonly hasPages: boolean;
}

export function findLimitedPlace(
  { fileName }: ts.SourceFile,
  { projectRoot }: RuleContext,
): LimitedPlace | null {
  if (SiteLayout.isSiteFile(fileName, projectRoot)) {
    return { name: "src/pages/", hasPages: true };
  }
  const location = ContextLayout.parseLocation(fileName, projectRoot);
  if (!location || LAYERS_WITH_OTHER_LIMITS.has(location.layer)) {
    return null;
  }
  const { context, layer } = location;
  return { name: `Layer "${layer}" in context "${context}"`, hasPages: layer === "pages" };
}
