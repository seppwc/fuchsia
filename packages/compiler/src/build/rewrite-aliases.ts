import { existsSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { ImportAliases } from "fuchsiajs/internal";
import ts from "typescript";
import { findModuleReferences } from "../rules/ast-helpers";

function toRelativeSpecifier(fromFile: string, targetFile: string): string {
  const path = relative(dirname(fromFile), targetFile).split(sep).join("/");
  return path.startsWith("../") ? path : `./${path}`;
}

/** Replaces `@/` and `~/` with relative paths, because Node.js cannot resolve them. */
export function rewriteAliases(source: string, filePath: string, sourceDir: string): string {
  const sourceFile = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true);
  return findModuleReferences(sourceFile)
    .flatMap(({ specifierNode }) => {
      const sourcePath =
        specifierNode &&
        ImportAliases.toSourceFile(specifierNode.text, (path) => existsSync(join(sourceDir, path)));
      return specifierNode && sourcePath
        ? [{ specifierNode, target: join(sourceDir, sourcePath) }]
        : [];
    })
    .sort((first, second) => second.specifierNode.pos - first.specifierNode.pos)
    .reduce(
      // From the end, so that the positions of the others stay valid.
      (rewritten, { specifierNode, target }) =>
        rewritten.slice(0, specifierNode.getStart()) +
        JSON.stringify(toRelativeSpecifier(filePath, target)) +
        rewritten.slice(specifierNode.getEnd()),
      source,
    );
}
