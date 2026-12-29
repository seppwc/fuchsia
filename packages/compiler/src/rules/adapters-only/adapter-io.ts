import type { CheckRule } from "../../program";
import { createDiagnostic } from "../ast-helpers";
import {
  describeGlobalUse,
  findGlobalUses,
  GLOBAL_OBJECT,
  GLOBAL_OBJECT_FIX,
  NETWORK_GLOBALS,
} from "../global-references";
import { findLimitedPlace } from "./limited-place";

const RULE_NAME = "adapter-io";
const NETWORK_FIX =
  "Declare a port in ports/, make the request in its adapter in adapters/, and add the port to uses.";
const PROCESS_FIX =
  "Read the setting in src/app.ts or in an adapter, and get what depends on it through a port.";

const FIXES_BY_GLOBAL: ReadonlyMap<string, string> = new Map([
  ...NETWORK_GLOBALS.map((name) => [name, NETWORK_FIX] as const),
  ["process", PROCESS_FIX],
  [GLOBAL_OBJECT, GLOBAL_OBJECT_FIX],
]);

/** Keeps network requests and the use of `process` in `adapters/`. */
export const adapterIoRule: CheckRule = (ctx) =>
  ctx.sourceFiles.flatMap((sourceFile) => {
    const place = findLimitedPlace(sourceFile, ctx);
    if (!place) {
      return [];
    }
    return findGlobalUses(sourceFile, ctx).flatMap((use) => {
      const fix = FIXES_BY_GLOBAL.get(use.name);
      if (fix === undefined) {
        return [];
      }
      const message = `${place.name} cannot use ${describeGlobalUse(use)}; only adapters may.`;
      return [createDiagnostic(sourceFile, use.node, RULE_NAME, message, fix)];
    });
  });
