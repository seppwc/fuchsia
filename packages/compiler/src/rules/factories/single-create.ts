import ts from "typescript";
import type { CheckRule } from "../../program";
import {
  createDiagnostic,
  forEachDescendant,
  getFunctionProperty,
  getPropertyType,
} from "../ast-helpers";
import { findFactoryCalls, getFactoryObject } from "./factory-calls";

const RULE_NAME = "single-create";

/** The names of the aggregates that an expression can be, which is more than one for a union. */
function getAggregateNames(expression: ts.Expression, checker: ts.TypeChecker): string[] {
  const type = checker.getTypeAtLocation(expression);
  const members = type.isUnion() ? type.types : [type];
  return members.flatMap((member) => {
    const nameType = getPropertyType(member, "__aggregate", checker);
    return nameType?.isStringLiteral() ? [nameType.value] : [];
  });
}

function findCreatedAggregates(method: ts.Node, checker: ts.TypeChecker): string[] {
  const names = new Set<string>();
  forEachDescendant(method, (node) => {
    if (ts.isCallExpression(node)) {
      getAggregateNames(node, checker).forEach((name) => names.add(name));
    }
  });
  return [...names];
}

/**
 * A caller saves what a factory method returns in one repository, so a second
 * kind of aggregate would be lost, or leave the caller guessing which it got.
 */
export const singleCreateRule: CheckRule = ({ sourceFiles, checker }) =>
  sourceFiles.flatMap((sourceFile) =>
    findFactoryCalls(sourceFile).flatMap((factoryCall) => {
      const methods = getFactoryObject(factoryCall, "methods");
      return (methods?.properties ?? []).flatMap((property) => {
        const methodName = property.name?.getText(sourceFile);
        const method = methods && methodName && getFunctionProperty(methods, methodName);
        if (!method) {
          return [];
        }
        const created = findCreatedAggregates(method, checker);
        if (created.length <= 1) {
          return [];
        }
        return [
          createDiagnostic(
            sourceFile,
            property,
            RULE_NAME,
            `${factoryCall.name}.${methodName}() creates more than one kind of aggregate: ${created.join(", ")}.`,
            "Write one method for each, such as byCard() and byBank(). To create a second aggregate after the first, use a subscriber.",
          ),
        ];
      });
    }),
  );
