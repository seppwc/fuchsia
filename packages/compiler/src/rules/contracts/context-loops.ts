import { ContextLayout } from "fuchsiajs/internal";
import type { RuleContext } from "../../program";
import { findModuleReferences, resolveImportTarget } from "../ast-helpers";
import { findDependencyLoops, type Dependency, type DependencyLoop } from "../dependency-loops";

/** Finds the adapters of one context that import the contract of another. */
function findContextCalls(ctx: RuleContext): Dependency[] {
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

/** Finds calls between contexts that lead back to where they start. */
export function findContextLoops(ctx: RuleContext): DependencyLoop[] {
  return findDependencyLoops(findContextCalls(ctx));
}
