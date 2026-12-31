import { relative, sep } from "node:path";
import { ContextLayout } from "fuchsiajs/internal";
import type { RuleContext } from "../../program";
import { findModuleReferences, resolveImportTarget } from "../ast-helpers";

export interface IndirectContextImport {
  /** The other context. */
  readonly context: string;
  /** The files in between and the file of the other context, relative to the project. */
  readonly path: readonly string[];
}

/** Follows the imports of a file outside the contexts until one is in a context other than `ownContext`. */
export function findIndirectContextImport(
  startFile: string,
  ownContext: string,
  ctx: RuleContext,
): IndirectContextImport | null {
  const queue: (readonly string[])[] = [[startFile]];
  const seen = new Set([startFile]);
  for (const path of queue) {
    const file = path[path.length - 1]!;
    const location = ContextLayout.parseLocation(file, ctx.projectRoot);
    if (location && location.context !== ownContext) {
      return {
        context: location.context,
        path: path.map((step) => relative(ctx.projectRoot, step).split(sep).join("/")),
      };
    }
    // The rules check the files of the own context themselves.
    const sourceFile = location ? undefined : ctx.program.getSourceFile(file);
    for (const { specifier } of sourceFile ? findModuleReferences(sourceFile) : []) {
      const target = specifier && resolveImportTarget(specifier, file, ctx);
      if (target && !seen.has(target)) {
        seen.add(target);
        queue.push([...path, target]);
      }
    }
  }
  return null;
}
