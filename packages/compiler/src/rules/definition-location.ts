import { relative, sep } from "node:path";
import type ts from "typescript";
import { TEST_FILE, type CheckRule, type Diagnostic } from "../program";
import { createDiagnostic, findFrameworkImports } from "./ast-helpers";

const RULE_NAME = "definition-location";
const LAYOUT_DIR = /^src\/(?:contexts|pages)\//;
/** The other definitions have no effect without one of these. */
const PLACED_DEFINITIONS: ReadonlySet<string> = new Set([
  "aggregate",
  "command",
  "page",
  "query",
  "saga",
  "subscriber",
]);

function checkFile(sourceFile: ts.SourceFile): Diagnostic[] {
  return findFrameworkImports(sourceFile)
    .filter(({ importedName }) => PLACED_DEFINITIONS.has(importedName))
    .map(({ node, importedName }) =>
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        `${importedName}() must be used in src/contexts/${importedName === "page" ? " or src/pages/" : ""}, because this file is not checked against the layout, and its examples do not run.`,
        importedName === "page"
          ? "Create a file for it with: fuchsia new page <name>, or fuchsia new page <context>/<name>"
          : `Create a file for it with: fuchsia new ${importedName} <context>/<name>`,
      ),
    );
}

/** Keeps definitions in the folders that the other rules and the examples cover. */
export const definitionLocationRule: CheckRule = ({ sourceFiles, projectRoot }) =>
  sourceFiles
    .filter(({ fileName }) => {
      const path = relative(projectRoot, fileName).split(sep).join("/");
      return !LAYOUT_DIR.test(path) && !TEST_FILE.test(path);
    })
    .flatMap(checkFile);
