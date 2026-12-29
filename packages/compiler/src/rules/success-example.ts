import ts from "typescript";
import type { CheckRule, Version } from "../program";
import {
  createDiagnostic,
  findDefinitions,
  forEachDescendant,
  getFunctionProperty,
  getPropertyByName,
  getPropertyType,
  HANDLER_BY_KIND,
  unwrapExpression,
  type HandlerNode,
} from "./ast-helpers";

const RULE_NAME = "success-example";
const FAILS_FROM: Version = "1.0.0";

function getMembers(type: ts.Type): readonly ts.Type[] {
  return type.isUnion() ? type.types : [type];
}

/** The types of the examples, also when they come from a variable or a spread. */
function getExampleTypes(examples: ts.Expression, checker: ts.TypeChecker): ts.Type[] {
  const expression = unwrapExpression(examples);
  if (ts.isArrayLiteralExpression(expression)) {
    return expression.elements.flatMap((element) =>
      ts.isSpreadElement(element)
        ? getExampleTypes(element.expression, checker)
        : [checker.getTypeAtLocation(element)],
    );
  }
  const elementType = checker.getIndexTypeOfType(
    checker.getTypeAtLocation(expression),
    ts.IndexKind.Number,
  );
  return elementType ? [elementType] : [];
}

/** Whether every value of the type expects an error. One that may not is taken as a success. */
function expectsError(exampleType: ts.Type, checker: ts.TypeChecker): boolean {
  return getMembers(exampleType).every((member) => {
    const expectType = getPropertyType(member, "expect", checker);
    return (
      expectType !== undefined &&
      getMembers(expectType).every((expectation) => {
        const error = checker.getPropertyOfType(expectation, "error");
        return error !== undefined && (error.flags & ts.SymbolFlags.Optional) === 0;
      })
    );
  });
}

function throws(handler: HandlerNode): boolean {
  let found = false;
  forEachDescendant(handler, (node) => {
    found ||= ts.isThrowStatement(node);
  });
  return found;
}

/**
 * Whether the handler can only end in a failure, such as that of an operation that was retired.
 * One that also throws may be unfinished: `throw new Error("Not implemented")`.
 */
function alwaysFails(handler: HandlerNode, checker: ts.TypeChecker): boolean {
  const returnType = checker.getSignatureFromDeclaration(handler)?.getReturnType();
  const resultType = returnType && checker.getAwaitedType(returnType);
  const okType = resultType && getPropertyType(resultType, "ok", checker);
  return okType !== undefined && checker.typeToString(okType) === "false" && !throws(handler);
}

/** Without a success, the examples may never reach the code that does the work. */
export const successExampleRule: CheckRule = (ctx) =>
  ctx.sourceFiles.flatMap((sourceFile) =>
    findDefinitions(sourceFile, ["command", "query", "page"], ctx).flatMap(({ kind, config }) => {
      const { checker } = ctx;
      const property = getPropertyByName(config, "examples");
      const handlerName = HANDLER_BY_KIND[kind];
      const handler = getFunctionProperty(config, handlerName);
      if (!property || !handler || alwaysFails(handler, checker)) {
        return [];
      }
      const examples = ts.isPropertyAssignment(property) ? property.initializer : undefined;
      const exampleTypes = examples ? getExampleTypes(examples, checker) : [];
      // The rule operation-rules reports a definition without examples.
      if (
        exampleTypes.length === 0 ||
        !exampleTypes.every((exampleType) => expectsError(exampleType, checker))
      ) {
        return [];
      }
      return [
        {
          ...createDiagnostic(
            sourceFile,
            property,
            RULE_NAME,
            `Every example of this ${kind}() expects an error, so none shows that ${handlerName}() works.`,
            kind === "page"
              ? "Add an example that expects { contains } or { data }."
              : "Add an example that expects { output }.",
          ),
          failsFrom: FAILS_FROM,
        },
      ];
    }),
  );
