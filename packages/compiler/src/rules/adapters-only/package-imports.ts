import type { CheckRule } from "../../program";
import {
  createDiagnostic,
  findModuleReferences,
  FRAMEWORK_MODULE,
  isOwnProjectReference,
} from "../ast-helpers";
import { findLimitedPlace } from "./limited-place";
import { importsOnlyContracts } from "./packaged-contracts";
import { findViewLibrary } from "./view-library";

const RULE_NAME = "package-imports";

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
        (place.hasPages && isViewLibrary(specifier)) ||
        importsOnlyContracts(node, sourceFile, ctx);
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
