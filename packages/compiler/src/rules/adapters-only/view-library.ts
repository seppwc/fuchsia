import { join, normalize } from "node:path";
import ts from "typescript";
import type { RuleContext } from "../../program";
import { forEachDescendant, getPropertyByName, resolveSymbol, unwrapExpression } from "../ast-helpers";

const APP_FILE = "src/app.ts";

/** Finds the object literal that an expression refers to, also through a constant or an import. */
function findObjectLiteral(
  symbolOrExpression: ts.Symbol | ts.Expression | undefined,
  checker: ts.TypeChecker,
): ts.ObjectLiteralExpression | null {
  if (symbolOrExpression === undefined) {
    return null;
  }
  if (!("kind" in symbolOrExpression)) {
    const declaration = resolveSymbol(symbolOrExpression, checker)?.valueDeclaration;
    const isConstant = declaration !== undefined && ts.isVariableDeclaration(declaration);
    return isConstant ? findObjectLiteral(declaration.initializer, checker) : null;
  }
  const expression = unwrapExpression(symbolOrExpression);
  if (ts.isObjectLiteralExpression(expression)) {
    return expression;
  }
  return ts.isIdentifier(expression)
    ? findObjectLiteral(checker.getSymbolAtLocation(expression), checker)
    : null;
}

function findPropertyObject(
  config: ts.ObjectLiteralExpression,
  name: string,
  checker: ts.TypeChecker,
): ts.ObjectLiteralExpression | null {
  const property = getPropertyByName(config, name);
  if (!property) {
    return null;
  }
  if (ts.isShorthandPropertyAssignment(property)) {
    return findObjectLiteral(checker.getShorthandAssignmentValueSymbol(property), checker);
  }
  return ts.isPropertyAssignment(property)
    ? findObjectLiteral(property.initializer, checker)
    : null;
}

/** The `library` in the `renderer` of `app()`, or `null` if `src/app.ts` does not name one. */
export function findViewLibrary({ sourceFiles, projectRoot, checker }: RuleContext): string | null {
  const appPath = join(projectRoot, APP_FILE);
  const appFile = sourceFiles.find(({ fileName }) => normalize(fileName) === appPath);
  if (!appFile) {
    return null;
  }

  let viewLibrary: string | null = null;
  forEachDescendant(appFile, (node) => {
    if (!ts.isCallExpression(node) || node.expression.getText() !== "app") {
      return;
    }
    const options = findObjectLiteral(node.arguments[0], checker);
    const renderer = options && findPropertyObject(options, "renderer", checker);
    const library = renderer && getPropertyByName(renderer, "library");
    if (library && ts.isPropertyAssignment(library)) {
      const name = unwrapExpression(library.initializer);
      viewLibrary = ts.isStringLiteralLike(name) ? name.text : viewLibrary;
    }
  });
  return viewLibrary;
}
