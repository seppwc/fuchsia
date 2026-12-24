import { ContextLayout } from "fuchsiajs";
import ts from "typescript";
import type { CheckRule, Diagnostic } from "../program";
import {
  createDiagnostic,
  findOperationConfigObjects,
  getRunFunction,
  type RunFunctionNode,
} from "./ast-helpers";

const MAX_RUN_STATEMENTS = 15;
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

function extractSingleReturn(stmt: ts.Statement): ts.ReturnStatement | null {
  if (ts.isReturnStatement(stmt)) {
    return stmt;
  }
  if (ts.isBlock(stmt) && stmt.statements.length === 1 && ts.isReturnStatement(stmt.statements[0]!)) {
    return stmt.statements[0]!;
  }
  return null;
}

function isFailureReturnExpression(expr: ts.Expression | undefined): boolean {
  if (!expr) {
    return false;
  }
  if (
    ts.isCallExpression(expr) &&
    ts.isPropertyAccessExpression(expr.expression) &&
    ts.isIdentifier(expr.expression.expression) &&
    expr.expression.expression.text === "fail"
  ) {
    return true;
  }
  if (ts.isIdentifier(expr)) {
    return true;
  }
  return false;
}

function isAllowedFailureIf(node: ts.IfStatement): boolean {
  if (node.elseStatement) {
    return false;
  }
  const singleReturn = extractSingleReturn(node.thenStatement);
  if (!singleReturn) {
    return false;
  }
  return isFailureReturnExpression(singleReturn.expression);
}

function countStatementsInRun(body: ts.ConciseBody): number {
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
  for (const stmt of body.statements) {
    visit(stmt);
  }
  return count;
}

export function checkRunBody(
  sourceFile: ts.SourceFile,
  runNode: RunFunctionNode,
  diagnostics: Diagnostic[],
): void {
  if (!runNode.body) {
    return;
  }

  const statementCount = countStatementsInRun(runNode.body);
  if (statementCount > MAX_RUN_STATEMENTS) {
    diagnostics.push(
      createDiagnostic(
        sourceFile,
        runNode,
        "thin-run",
        `run() has ${statementCount} statements, exceeding the maximum of ${MAX_RUN_STATEMENTS}.`,
        "Move business logic into domain aggregates, value objects, or domain services.",
      ),
    );
  }

  function visit(node: ts.Node): void {
    if (
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isWhileStatement(node) ||
      ts.isDoStatement(node)
    ) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          "thin-run",
          "Loops are not allowed inside operation run().",
          "Move iteration logic into a domain aggregate or value object method.",
        ),
      );
      return;
    }

    if (ts.isSwitchStatement(node)) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          "thin-run",
          "switch statements are not allowed inside operation run().",
          "Move branching logic into domain methods or separate operations.",
        ),
      );
      return;
    }

    if (ts.isIfStatement(node) && !isAllowedFailureIf(node)) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          "thin-run",
          "Only single-return failure guard if statements are allowed inside operation run().",
          "Replace branching logic with domain methods or a failure guard: if (...) return fail.<error>(...).",
        ),
      );
      return;
    }

    if (ts.isBinaryExpression(node) && ARITHMETIC_OPERATORS.has(node.operatorToken.kind)) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          "thin-run",
          "Arithmetic operations are not allowed inside operation run().",
          "Move calculations into a domain value object or aggregate method.",
        ),
      );
    } else if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken)
    ) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          "thin-run",
          "Increment/decrement operators are not allowed inside operation run().",
          "Move calculations into a domain value object or aggregate method.",
        ),
      );
    }

    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      (node.expression.name.text === "filter" || node.expression.name.text === "reduce")
    ) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          "thin-run",
          `Array .${node.expression.name.text}() is not allowed inside operation run().`,
          "Move collection filtering or reduction into a domain method or read port.",
        ),
      );
    }

    if (ts.isFunctionDeclaration(node)) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          "thin-run",
          "Local helper functions are not allowed inside operation run().",
          "Move helper logic into a domain value object or aggregate.",
        ),
      );
      return;
    }

    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      diagnostics.push(
        createDiagnostic(
          sourceFile,
          node,
          "thin-run",
          "Local helper functions are not allowed inside operation run().",
          "Move helper logic into a domain value object or aggregate.",
        ),
      );
      return;
    }

    ts.forEachChild(node, visit);
  }

  ts.forEachChild(runNode.body, visit);
}

export const thinRunRule: CheckRule = (ctx) => {
  const diagnostics: Diagnostic[] = [];

  for (const sourceFile of ctx.sourceFiles) {
    const isOperationFile = ContextLayout.parseOperationPath(sourceFile.fileName) !== null;
    if (isOperationFile) {
      for (const stmt of sourceFile.statements) {
        if (ts.isFunctionDeclaration(stmt)) {
          diagnostics.push(
            createDiagnostic(
              sourceFile,
              stmt,
              "thin-run",
              "Helper functions are not allowed in operation files.",
              "Move helper logic into a domain value object or aggregate.",
            ),
          );
        } else if (ts.isVariableStatement(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            if (
              decl.initializer &&
              (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))
            ) {
              diagnostics.push(
                createDiagnostic(
                  sourceFile,
                  decl,
                  "thin-run",
                  "Helper functions are not allowed in operation files.",
                  "Move helper logic into a domain value object or aggregate.",
                ),
              );
            }
          }
        }
      }
    }

    for (const configObj of findOperationConfigObjects(sourceFile)) {
      const runNode = getRunFunction(configObj);
      if (runNode) {
        checkRunBody(sourceFile, runNode, diagnostics);
      }
    }
  }

  return diagnostics;
};
