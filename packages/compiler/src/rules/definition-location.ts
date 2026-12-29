import { relative, sep } from "node:path";
import { ContextLayout, type ContextLayer } from "fuchsiajs";
import type ts from "typescript";
import { TEST_FILE, type CheckRule, type Diagnostic, type RuleContext } from "../program";
import { createDiagnostic, findFrameworkImports } from "./ast-helpers";

const RULE_NAME = "definition-location";
const CONTEXTS_DIR = "src/contexts/";
const SITE_PAGES_DIR = "src/pages/";
const SHARED_DIR = "src/shared/";
/** The places for a definition that are not in a context. */
const PLACES_OUTSIDE_CONTEXTS: ReadonlyMap<string, string> = new Map([
  ["page", SITE_PAGES_DIR],
  ["value", SHARED_DIR],
]);

const LAYERS_BY_DEFINITION: ReadonlyMap<string, readonly ContextLayer[]> = new Map([
  ["aggregate", ["domain"]],
  ["entity", ["domain"]],
  ["factory", ["domain"]],
  ["strategy", ["domain"]],
  ["value", ["domain"]],
  ["event", ["domain", "events"]],
  ["readPort", ["ports"]],
  ["writePort", ["ports"]],
  ["repository", ["ports"]],
  ["guard", ["access"]],
  ["command", ["operations"]],
  ["query", ["operations"]],
  ["page", ["pages"]],
  ["subscriber", ["subscribers"]],
  ["saga", ["sagas"]],
  ["step", ["sagas"]],
  ["adapter", ["adapters"]],
]);

/** The rules no-domain-io and port-declaration already limit what these contain, and src/shared/. */
const LAYERS_WITH_OWN_RULE: ReadonlySet<ContextLayer> = new Set(["domain", "ports"]);

function describePlaces(definition: string, layers: readonly ContextLayer[]): string {
  const places = layers.map(
    (layer) => `${CONTEXTS_DIR}<context>/${layer === "events" ? "events.ts" : `${layer}/`}`,
  );
  const outsideContexts = PLACES_OUTSIDE_CONTEXTS.get(definition);
  return [...places, ...(outsideContexts === undefined ? [] : [outsideContexts])].join(" or ");
}

function checkFile(sourceFile: ts.SourceFile, { projectRoot }: RuleContext): Diagnostic[] {
  const path = relative(projectRoot, sourceFile.fileName).split(sep).join("/");
  const layer = ContextLayout.parseLocation(sourceFile.fileName, projectRoot)?.layer;
  // The rule context-layout reports a file in a context that belongs to no layer.
  const isReportedElsewhere =
    layer === undefined ? path.startsWith(CONTEXTS_DIR) : LAYERS_WITH_OWN_RULE.has(layer);
  const isShared = ContextLayout.isSharedFile(sourceFile.fileName, projectRoot);
  if (TEST_FILE.test(path) || isReportedElsewhere || isShared) {
    return [];
  }

  return findFrameworkImports(sourceFile).flatMap(({ node, importedName }) => {
    const layers = LAYERS_BY_DEFINITION.get(importedName);
    const isAllowed =
      layers === undefined ||
      (layer !== undefined && layers.includes(layer)) ||
      (importedName === "page" && path.startsWith(SITE_PAGES_DIR));
    if (isAllowed) {
      return [];
    }
    const places = describePlaces(importedName, layers);
    return [
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        `${importedName}() must be used in ${places}, because the rules for it only apply there.`,
        `Move the definition to a file in ${places}, and import it from there.`,
      ),
    ];
  });
}

/** Keeps each definition in the folder whose rules apply to it. */
export const definitionLocationRule: CheckRule = (ctx) =>
  ctx.sourceFiles.flatMap((sourceFile) => checkFile(sourceFile, ctx));
