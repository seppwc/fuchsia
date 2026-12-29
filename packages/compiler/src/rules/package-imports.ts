import { ContextLayout, SiteLayout, type ContextLayer } from "fuchsiajs";
import type ts from "typescript";
import type { CheckRule, RuleContext } from "../program";
import {
  createDiagnostic,
  findModuleReferences,
  FRAMEWORK_MODULE,
  isOwnProjectReference,
} from "./ast-helpers";

const RULE_NAME = "package-imports";
const VIEW_LIBRARIES = ["react", "preact", "vue", "solid-js", "lit", "htm", "@kitajs/html"];

/** `adapters/` may import any package. The rules no-domain-io and port-declaration check the rest. */
const LAYERS_WITH_OTHER_LIMITS: ReadonlySet<ContextLayer> = new Set(["adapters", "domain", "ports"]);

const PORT_FIX =
  "For a small helper, use plain JavaScript or write a function in src/shared/. For anything else, declare a port in ports/, and import the package in its adapter.";
const VIEW_FIX = `Pages may import only ${VIEW_LIBRARIES.join(", ")}.`;

/** Creates the message for a package, or `null` if it may be imported. */
type DescribePackage = (packageName: string) => { message: string; fix: string } | null;

function isViewLibrary(specifier: string): boolean {
  return VIEW_LIBRARIES.some(
    (library) => specifier === library || specifier.startsWith(`${library}/`),
  );
}

function describeSitePackage(specifier: string): ReturnType<DescribePackage> {
  return isViewLibrary(specifier)
    ? null
    : {
        message: `src/pages/ cannot import the package "${specifier}", because it is not a known view library.`,
        fix: `${VIEW_FIX} Move a page that needs anything else to the pages/ folder of a context, and use a port.`,
      };
}

/** How to check the packages of a file, or `null` if this rule does not limit them. */
function findPackageCheck(
  { fileName }: ts.SourceFile,
  { projectRoot }: RuleContext,
): DescribePackage | null {
  if (SiteLayout.isSiteFile(fileName, projectRoot)) {
    return describeSitePackage;
  }
  const location = ContextLayout.parseLocation(fileName, projectRoot);
  if (!location || LAYERS_WITH_OTHER_LIMITS.has(location.layer)) {
    return null;
  }
  const { context, layer } = location;
  return (specifier) =>
    layer === "pages" && isViewLibrary(specifier)
      ? null
      : {
          message: `Layer "${layer}" in context "${context}" cannot import the package "${specifier}"; only adapters may.`,
          fix: layer === "pages" ? `${VIEW_FIX} ${PORT_FIX}` : PORT_FIX,
        };
}

/** Keeps packages, such as a database client, in `adapters/`. */
export const packageImportsRule: CheckRule = (ctx) =>
  ctx.sourceFiles.flatMap((sourceFile) => {
    const describePackage = findPackageCheck(sourceFile, ctx);
    if (!describePackage) {
      return [];
    }
    return findModuleReferences(sourceFile).flatMap(({ node, specifier }) => {
      const isPackage =
        specifier !== null &&
        specifier !== FRAMEWORK_MODULE &&
        !isOwnProjectReference(specifier, sourceFile, ctx);
      const violation = isPackage && describePackage(specifier);
      return violation
        ? [createDiagnostic(sourceFile, node, RULE_NAME, violation.message, violation.fix)]
        : [];
    });
  });
