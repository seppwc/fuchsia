import { ContextLayout, SiteLayout, type ContextLayer } from "fuchsiajs";
import type ts from "typescript";
import type { CheckRule, RuleContext } from "../../program";
import {
  createDiagnostic,
  findModuleReferences,
  FRAMEWORK_MODULE,
  isOwnProjectReference,
} from "../ast-helpers";
import { findViewLibrary } from "./view-library";

const RULE_NAME = "package-imports";

/** `adapters/` may import any package. The rules no-domain-io and port-declaration check the rest. */
const LAYERS_WITH_OTHER_LIMITS: ReadonlySet<ContextLayer> = new Set(["adapters", "domain", "ports"]);

const PORT_FIX =
  "For a small helper, use plain JavaScript or write a function in src/shared/. For anything else, declare a port in ports/, and import the package in its adapter.";
const LIBRARY_OPTION = 'renderer: { library: "<package>", render }';

function describePagesFix(viewLibrary: string | null): string {
  const viewLibraryFix =
    viewLibrary === null
      ? `If pages build their HTML with this package, name it in app() in src/app.ts: ${LIBRARY_OPTION}.`
      : `Pages may import only "${viewLibrary}", the library of the renderer in src/app.ts.`;
  return `${viewLibraryFix} ${PORT_FIX}`;
}

/** Where the packages of a file are limited, or `null` if this rule does not limit them. */
function findLimitedPlace(
  { fileName }: ts.SourceFile,
  { projectRoot }: RuleContext,
): { readonly name: string; readonly hasPages: boolean } | null {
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

/** Keeps packages, such as a database client, in `adapters/`. */
export const packageImportsRule: CheckRule = (ctx) => {
  const viewLibrary = findViewLibrary(ctx);
  const isViewLibrary = (specifier: string) =>
    viewLibrary !== null &&
    (specifier === viewLibrary || specifier.startsWith(`${viewLibrary}/`));

  return ctx.sourceFiles.flatMap((sourceFile) => {
    const place = findLimitedPlace(sourceFile, ctx);
    if (!place) {
      return [];
    }
    return findModuleReferences(sourceFile).flatMap(({ node, specifier }) => {
      const isAllowed =
        specifier === null ||
        specifier === FRAMEWORK_MODULE ||
        isOwnProjectReference(specifier, sourceFile, ctx) ||
        (place.hasPages && isViewLibrary(specifier));
      return isAllowed
        ? []
        : [
            createDiagnostic(
              sourceFile,
              node,
              RULE_NAME,
              `${place.name} cannot import the package "${specifier}"; only adapters may.`,
              place.hasPages ? describePagesFix(viewLibrary) : PORT_FIX,
            ),
          ];
    });
  });
};
