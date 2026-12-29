import ts from "typescript";
import type { CheckRule } from "../../program";
import { createDiagnostic, forEachDescendant } from "../ast-helpers";
import { describeGlobalUse, isGlobalReference, NETWORK_GLOBALS } from "../global-references";
import { findLimitedPlace } from "./limited-place";

const RULE_NAME = "adapter-io";
const NETWORK_FIX =
  "Declare a port in ports/, make the request in its adapter in adapters/, and add the port to uses.";
const PROCESS_FIX =
  "Read the setting in src/app.ts or in an adapter, and get what depends on it through a port.";

const FIXES_BY_GLOBAL: ReadonlyMap<string, string> = new Map([
  ...NETWORK_GLOBALS.map((name) => [name, NETWORK_FIX] as const),
  ["process", PROCESS_FIX],
]);

/** Keeps network requests and the use of `process` in `adapters/`. */
export const adapterIoRule: CheckRule = (ctx) =>
  ctx.sourceFiles.flatMap((sourceFile) => {
    const place = findLimitedPlace(sourceFile, ctx);
    if (!place) {
      return [];
    }
    const identifiers: ts.Identifier[] = [];
    forEachDescendant(sourceFile, (node) => {
      if (ts.isIdentifier(node)) {
        identifiers.push(node);
      }
    });
    return identifiers.flatMap((identifier) => {
      const fix = FIXES_BY_GLOBAL.get(identifier.text);
      if (fix === undefined || !isGlobalReference(identifier, ctx)) {
        return [];
      }
      const message = `${place.name} cannot use ${describeGlobalUse(identifier)}; only adapters may.`;
      return [createDiagnostic(sourceFile, identifier, RULE_NAME, message, fix)];
    });
  });
