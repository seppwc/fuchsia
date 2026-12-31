import { ContextLayout } from "fuchsiajs/internal";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext, Version } from "../program";
import {
  createDiagnostic,
  findDefinitions,
  getFunctionProperty,
  getPropertyType,
  HANDLER_BY_KIND,
  unwrapExpression,
  type DefinitionKind,
  type HandlerNode,
} from "./ast-helpers";
import { isContextMember, type HandlerScope } from "./handler-context";

const RULE_NAME = "thin-run";
const MAX_STATEMENTS = 15;
const AGGREGATE_STATE_FAILS_FROM: Version = "1.0.0";
const HELPER_FIX = "Move helper logic into a domain value object or aggregate.";
const BRANCHING_FIX =
  "Move the decision into the domain, or use a failure guard: if (...) return fail.<error>(...).";
const CALCULATION_FIX = "Move calculations into a domain value object or aggregate method.";
/** Until then, what the rule finds in a subscriber is a warning. */
const SUBSCRIBERS_FAIL_FROM: Version = "1.0.0";

const COORDINATORS: readonly DefinitionKind[] = [
  "command",
  "query",
  "page",
  "saga",
  "step",
  "subscriber",
];

const COLLECTION_METHODS = new Set([
  "every",
  "filter",
  "find",
  "flatMap",
  "forEach",
  "reduce",
  "reduceRight",
  "some",
  "sort",
]);
const ARITHMETIC_OPERATORS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.PlusToken,
  ts.SyntaxKind.MinusToken,
  ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.SlashToken,
  ts.SyntaxKind.PercentToken,
  ts.SyntaxKind.AsteriskAsteriskToken,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken,
]);

interface CoordinatorScope extends HandlerScope {
  readonly kind: DefinitionKind;
}

interface Violation {
  readonly message: string;
  readonly fix: string;
  readonly failsFrom?: Version;
}

function isFunctionInitializer(declaration: ts.VariableDeclaration): boolean {
  const { initializer } = declaration;
  return (
    initializer !== undefined &&
    (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
  );
}

function getSingleReturn(statement: ts.Statement): ts.ReturnStatement | null {
  const [first, ...rest] = ts.isBlock(statement) ? statement.statements : [statement];
  return first && rest.length === 0 && ts.isReturnStatement(first) ? first : null;
}

function isFailCall(expression: ts.Expression, scope: HandlerScope): boolean {
  return (
    ts.isCallExpression(expression) &&
    ts.isPropertyAccessExpression(expression.expression) &&
    isContextMember(expression.expression.expression, "fail", scope)
  );
}

/** Whether the value is a failed result, such as one an aggregate action returned. */
function isFailedResult(expression: ts.Expression, checker: ts.TypeChecker): boolean {
  const okType = getPropertyType(checker.getTypeAtLocation(expression), "ok", checker);
  return okType !== undefined && checker.typeToString(okType) === "false";
}

function isFailureGuard(node: ts.IfStatement, scope: HandlerScope): boolean {
  const returned = getSingleReturn(node.thenStatement)?.expression;
  return (
    node.elseStatement === undefined &&
    returned !== undefined &&
    (isFailCall(returned, scope) || isFailedResult(returned, scope.checker))
  );
}

function isAggregateState(expression: ts.Expression, checker: ts.TypeChecker): boolean {
  const target = unwrapExpression(expression);
  return (
    ts.isPropertyAccessExpression(target) &&
    target.name.text === "state" &&
    checker.getPropertyOfType(
      checker.getNonNullableType(checker.getTypeAtLocation(target.expression)),
      "__aggregate",
    ) !== undefined
  );
}

/**
 * Finds a field of an aggregate that a condition looks at itself, such as `order.state.status`.
 * A call decides elsewhere, so `canRefund(order.state)` is fine.
 */
function findAggregateField(
  condition: ts.Node,
  checker: ts.TypeChecker,
): ts.PropertyAccessExpression | undefined {
  if (ts.isCallExpression(condition)) {
    return undefined;
  }
  if (ts.isPropertyAccessExpression(condition) && isAggregateState(condition.expression, checker)) {
    return condition;
  }
  return ts.forEachChild(condition, (child) => findAggregateField(child, checker));
}

function findAggregateDecision(
  { expression }: ts.IfStatement,
  where: string,
  checker: ts.TypeChecker,
): Violation | null {
  const field = findAggregateField(expression, checker);
  return field
    ? {
        message: `Deciding on "${field.getText()}" is not allowed ${where}, because the rule belongs to the aggregate.`,
        fix: "Check it in the action, and return fail.<error>(...) there. For a rule about more than one aggregate, call a function in domain/.",
        failsFrom: AGGREGATE_STATE_FAILS_FROM,
      }
    : null;
}

function getArrayMethod(node: ts.Node, checker: ts.TypeChecker): string | null {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) {
    return null;
  }
  const { expression: receiver, name } = node.expression;
  if (!COLLECTION_METHODS.has(name.text)) {
    return null;
  }
  const receiverType = checker.getNonNullableType(checker.getTypeAtLocation(receiver));
  return checker.isArrayType(receiverType) || checker.isTupleType(receiverType) ? name.text : null;
}

function isIncrement(node: ts.Node): boolean {
  return (
    (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken ||
      node.operator === ts.SyntaxKind.MinusMinusToken)
  );
}

/** Finds `condition && doSomething()` used as a statement. */
function isConditionalStatement(node: ts.Node): boolean {
  if (!ts.isExpressionStatement(node)) {
    return false;
  }
  const expression = unwrapExpression(node.expression);
  return (
    ts.isBinaryExpression(expression) &&
    (expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      expression.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
      expression.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
  );
}

/** A subscriber has no caller that needs a failure, so it may just stop, or throw to be tried again. */
function isStopGuard(node: ts.IfStatement): boolean {
  const [stop, ...others] = ts.isBlock(node.thenStatement)
    ? node.thenStatement.statements
    : [node.thenStatement];
  return (
    node.elseStatement === undefined &&
    stop !== undefined &&
    others.length === 0 &&
    (ts.isThrowStatement(stop) || (ts.isReturnStatement(stop) && stop.expression === undefined))
  );
}

function isAllowedGuard(node: ts.IfStatement, scope: CoordinatorScope): boolean {
  return scope.kind === "subscriber" ? isStopGuard(node) : isFailureGuard(node, scope);
}

function findViolation(
  node: ts.Node,
  handlerName: string,
  scope: CoordinatorScope,
): Violation | null {
  const where = `inside ${handlerName}()`;

  if (ts.isIterationStatement(node, false)) {
    return {
      message: `Loops are not allowed ${where}.`,
      fix: "Move iteration logic into a domain aggregate or value object method.",
    };
  }
  if (ts.isSwitchStatement(node)) {
    return { message: `switch statements are not allowed ${where}.`, fix: BRANCHING_FIX };
  }
  if (ts.isIfStatement(node) && !isAllowedGuard(node, scope)) {
    return scope.kind === "subscriber"
      ? {
          message: `An if statement may only return or throw ${where} of a subscriber.`,
          fix: "Move the decision into the domain, or stop early: if (...) return.",
        }
      : {
          message: `Only single-return failure guard if statements are allowed ${where}.`,
          fix: BRANCHING_FIX,
        };
  }
  if (ts.isIfStatement(node)) {
    return findAggregateDecision(node, where, scope.checker);
  }
  if (ts.isConditionalExpression(node) || isConditionalStatement(node)) {
    return { message: `Conditional expressions are not allowed ${where}.`, fix: BRANCHING_FIX };
  }
  if (
    (ts.isBinaryExpression(node) && ARITHMETIC_OPERATORS.has(node.operatorToken.kind)) ||
    isIncrement(node)
  ) {
    return { message: `Arithmetic operations are not allowed ${where}.`, fix: CALCULATION_FIX };
  }
  const arrayMethod = getArrayMethod(node, scope.checker);
  if (arrayMethod !== null) {
    return {
      message: `Array .${arrayMethod}() is not allowed ${where}.`,
      fix: "Move collection logic into a domain method or read port.",
    };
  }
  if (
    ts.isFunctionDeclaration(node) ||
    (ts.isVariableDeclaration(node) && isFunctionInitializer(node))
  ) {
    return { message: `Local helper functions are not allowed ${where}.`, fix: HELPER_FIX };
  }
  return null;
}

function countStatements(body: ts.ConciseBody): number {
  if (!ts.isBlock(body)) {
    return 1;
  }
  let count = 0;
  function visit(node: ts.Node): void {
    if (ts.isStatement(node) && !ts.isBlock(node)) {
      count += 1;
    }
    ts.forEachChild(node, visit);
  }
  body.statements.forEach(visit);
  return count;
}

function checkHandlerBody(
  sourceFile: ts.SourceFile,
  handler: HandlerNode,
  handlerName: string,
  kind: DefinitionKind,
  { checker }: RuleContext,
): Diagnostic[] {
  if (!handler.body) {
    return [];
  }

  const diagnostics: Diagnostic[] = [];
  const statementCount = countStatements(handler.body);
  if (statementCount > MAX_STATEMENTS) {
    diagnostics.push(
      createDiagnostic(
        sourceFile,
        handler,
        RULE_NAME,
        `${handlerName}() has ${statementCount} statements, exceeding the maximum of ${MAX_STATEMENTS}.`,
        "Move business logic into domain aggregates, value objects, or domain services.",
      ),
    );
  }

  function visit(node: ts.Node): void {
    const violation = findViolation(node, handlerName, { handler, checker, kind });
    if (violation) {
      const { message, fix, failsFrom } = violation;
      diagnostics.push({
        ...createDiagnostic(sourceFile, node, RULE_NAME, message, fix),
        ...(failsFrom === undefined ? {} : { failsFrom }),
      });
      // A warning must not hide an error in the same statement.
      if (failsFrom === undefined) {
        return;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(handler.body);
  return diagnostics;
}

function checkTopLevelHelpers(sourceFile: ts.SourceFile): Diagnostic[] {
  return sourceFile.statements
    .flatMap((statement): readonly ts.Node[] => {
      if (ts.isFunctionDeclaration(statement)) {
        return [statement];
      }
      return ts.isVariableStatement(statement)
        ? statement.declarationList.declarations.filter(isFunctionInitializer)
        : [];
    })
    .map((node) =>
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        "Helper functions are not allowed in operation files.",
        HELPER_FIX,
      ),
    );
}

/** Keeps decisions and calculations out of the functions that coordinate, such as `run()` and `load()`. */
export const thinRunRule: CheckRule = (ctx) =>
  ctx.sourceFiles.flatMap((sourceFile) => {
    const isOperationFile = ContextLayout.parseOperationPath(sourceFile.fileName) !== null;
    return [
      ...(isOperationFile ? checkTopLevelHelpers(sourceFile) : []),
      ...findDefinitions(sourceFile, COORDINATORS, ctx).flatMap(({ kind, config }) =>
        [HANDLER_BY_KIND[kind], ...(kind === "step" ? ["waitFor"] : [])]
          .flatMap((handlerName) => {
            const handler = getFunctionProperty(config, handlerName);
            return handler ? checkHandlerBody(sourceFile, handler, handlerName, kind, ctx) : [];
          })
          .map((diagnostic) =>
            kind === "subscriber"
              ? { ...diagnostic, failsFrom: SUBSCRIBERS_FAIL_FROM }
              : diagnostic,
          ),
      ),
    ];
  });
