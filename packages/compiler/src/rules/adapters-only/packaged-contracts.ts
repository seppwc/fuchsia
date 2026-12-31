import { ContextLayout } from "fuchsiajs/internal";
import ts from "typescript";
import type { RuleContext } from "../../program";

const CONTRACT_TYPE = "ContractDefinition";

function isContract(name: ts.Identifier, { checker }: RuleContext): boolean {
  return checker.getTypeAtLocation(name).getSymbol()?.name === CONTRACT_TYPE;
}

/**
 * Whether a file that reacts to events imports only contracts, such as
 * `import { Billing } from "@acme/billing"`. It may do the same with other contexts of the app.
 */
export function importsOnlyContracts(
  node: ts.Node,
  { fileName }: ts.SourceFile,
  ctx: RuleContext,
): boolean {
  const layer = ContextLayout.parseLocation(fileName, ctx.projectRoot)?.layer;
  if (layer === undefined || !ContextLayout.isImportAllowed(layer, "index", false)) {
    return false;
  }
  if (!ts.isImportDeclaration(node) || !node.importClause || node.importClause.name) {
    return false;
  }
  const { namedBindings } = node.importClause;
  return (
    namedBindings !== undefined &&
    ts.isNamedImports(namedBindings) &&
    namedBindings.elements.length > 0 &&
    namedBindings.elements.every(({ name }) => isContract(name, ctx))
  );
}
