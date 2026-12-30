import { ContextLayout } from "fuchsiajs";
import type ts from "typescript";
import type { RuleContext } from "../../program";
import { findModuleReferences, resolveImportTarget } from "../ast-helpers";

/** An adapter of one context that imports the contract of another. */
interface ContextCall {
  readonly sourceFile: ts.SourceFile;
  readonly node: ts.Node;
  readonly from: string;
  readonly to: string;
}

function findContextCalls(ctx: RuleContext): ContextCall[] {
  return ctx.sourceFiles.flatMap((sourceFile) => {
    const from = ContextLayout.parseLocation(sourceFile.fileName, ctx.projectRoot);
    if (from?.layer !== "adapters") {
      return [];
    }
    return findModuleReferences(sourceFile).flatMap(({ node, specifier }) => {
      const target = specifier && resolveImportTarget(specifier, sourceFile.fileName, ctx);
      const to = target ? ContextLayout.parseLocation(target, ctx.projectRoot) : null;
      return to?.layer === "index" && to.context !== from.context
        ? [{ sourceFile, node, from: from.context, to: to.context }]
        : [];
    });
  });
}

/** The shortest way from one context to another, with both ends. */
function findPath(start: string, end: string, calls: readonly ContextCall[]): string[] | null {
  const queue = [[start]];
  const seen = new Set([start]);
  for (const path of queue) {
    const last = path[path.length - 1]!;
    if (last === end) {
      return path;
    }
    for (const { from, to } of calls) {
      if (from === last && !seen.has(to)) {
        seen.add(to);
        queue.push([...path, to]);
      }
    }
  }
  return null;
}

/** Finds calls between contexts that lead back to where they start. */
export function findContextLoops(
  ctx: RuleContext,
): (Pick<ContextCall, "sourceFile" | "node"> & { readonly path: readonly string[] })[] {
  const calls = findContextCalls(ctx);
  return calls.flatMap(({ sourceFile, node, from, to }) => {
    const wayBack = findPath(to, from, calls);
    return wayBack ? [{ sourceFile, node, path: [from, ...wayBack] }] : [];
  });
}
