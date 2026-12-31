import { ContextLayout } from "fuchsiajs/internal";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../../program";
import {
  createDiagnostic,
  findDefinitions,
  forEachDescendant,
  getFrameworkFunctionName,
  getPropertyByName,
  resolveSymbol,
  unwrapExpression,
  type Definition,
} from "../ast-helpers";
import { findContextLoops } from "./context-loops";

const RULE_NAME = "context-contract";
const INTERNAL = "internal";
const ACCESS_WITHOUT_ACTOR: ReadonlySet<string> = new Set([INTERNAL, "public"]);
const SCHEMA_FIX =
  "Define the schema in schemas.ts, and pass the same variable to the contract() and to one query() of this context.";

interface ContractMethod {
  readonly name: string;
  readonly node: ts.Node;
  /** `undefined` for a schema that is not a variable. */
  readonly schema: ts.Symbol | undefined;
}

interface Operation extends Definition {
  readonly sourceFile: ts.SourceFile;
  readonly context: string;
  readonly schema: ts.Symbol | undefined;
}

/** The variable that a property has as its value, also when it was imported. */
function findValueSymbol(
  property: ts.ObjectLiteralElementLike | undefined,
  { checker }: RuleContext,
): ts.Symbol | undefined {
  if (!property) {
    return undefined;
  }
  if (ts.isShorthandPropertyAssignment(property)) {
    return resolveSymbol(checker.getShorthandAssignmentValueSymbol(property), checker);
  }
  return ts.isPropertyAssignment(property)
    ? resolveSymbol(checker.getSymbolAtLocation(unwrapExpression(property.initializer)), checker)
    : undefined;
}

function findMethods(sourceFile: ts.SourceFile, ctx: RuleContext): ContractMethod[] {
  const methods: ContractMethod[] = [];
  forEachDescendant(sourceFile, (node) => {
    if (!ts.isCallExpression(node) || getFrameworkFunctionName(node.expression, ctx) !== "contract") {
      return;
    }
    const config = node.arguments[1] && unwrapExpression(node.arguments[1]);
    const property =
      config && ts.isObjectLiteralExpression(config) && getPropertyByName(config, "methods");
    const value =
      property && ts.isPropertyAssignment(property) && unwrapExpression(property.initializer);
    if (!value || !ts.isObjectLiteralExpression(value)) {
      return;
    }
    for (const method of value.properties) {
      methods.push({
        name: method.name?.getText(sourceFile) ?? "...",
        node: method,
        schema: findValueSymbol(method, ctx),
      });
    }
  });
  return methods;
}

function findOperations(ctx: RuleContext): Operation[] {
  return ctx.sourceFiles.flatMap((sourceFile) => {
    const location = ContextLayout.parseLocation(sourceFile.fileName, ctx.projectRoot);
    if (location?.layer !== "operations") {
      return [];
    }
    return findDefinitions(sourceFile, ["command", "query"], ctx).map((definition) => ({
      ...definition,
      sourceFile,
      context: location.context,
      schema: findValueSymbol(getPropertyByName(definition.config, "schema"), ctx),
    }));
  });
}

function readAccess({ config }: Definition, { checker }: RuleContext): string | null {
  const property = getPropertyByName(config, "access");
  if (!property || !ts.isPropertyAssignment(property)) {
    return null;
  }
  const type = checker.getTypeAtLocation(unwrapExpression(property.initializer));
  return type.isStringLiteral() ? type.value : null;
}

function describeMethodProblem(
  { name, schema }: ContractMethod,
  operations: readonly Operation[],
  ctx: RuleContext,
): { readonly message: string; readonly fix: string } | null {
  const answers = schema ? operations.filter((operation) => operation.schema === schema) : [];
  const [answer] = answers;
  if (!answer) {
    return { message: `No query in this context has the schema of "${name}".`, fix: SCHEMA_FIX };
  }
  if (answers.length > 1) {
    return {
      message: `${answers.length} operations have the schema of "${name}", so it is not clear which one answers.`,
      fix: "Give each operation a schema of its own.",
    };
  }
  if (answer.kind !== "query") {
    return {
      message: `"${name}" is a command, and a contract offers only queries.`,
      fix: "To let another context cause a change, publish an event, and react to it in a subscriber or a saga.",
    };
  }
  return ACCESS_WITHOUT_ACTOR.has(readAccess(answer, ctx) ?? "")
    ? null
    : {
        message: `The query for "${name}" needs an actor, and calls between contexts have none.`,
        fix: 'Set access: "internal". For browsers, write another query with its own access.',
      };
}

function checkContract(
  sourceFile: ts.SourceFile,
  context: string,
  operations: readonly Operation[],
  ctx: RuleContext,
): Diagnostic[] {
  const ownOperations = operations.filter((operation) => operation.context === context);
  return findMethods(sourceFile, ctx).flatMap((method) => {
    const problem = describeMethodProblem(method, ownOperations, ctx);
    return problem
      ? [createDiagnostic(sourceFile, method.node, RULE_NAME, problem.message, problem.fix)]
      : [];
  });
}

/** Keeps each `contract()` in line with the queries that answer, as the app does at startup. */
export const contextContractRule: CheckRule = (ctx) => {
  const operations = findOperations(ctx);
  const contracts = ctx.sourceFiles.flatMap((sourceFile) => {
    const location = ContextLayout.parseLocation(sourceFile.fileName, ctx.projectRoot);
    return location?.layer === "index" ? [{ sourceFile, context: location.context }] : [];
  });
  const offered = new Set(
    contracts.flatMap(({ sourceFile }) => findMethods(sourceFile, ctx).map(({ schema }) => schema)),
  );
  const unused = operations.filter(
    (operation) =>
      readAccess(operation, ctx) === INTERNAL &&
      (operation.schema === undefined || !offered.has(operation.schema)),
  );
  return [
    ...contracts.flatMap(({ sourceFile, context }) =>
      checkContract(sourceFile, context, operations, ctx),
    ),
    ...unused.map(({ sourceFile, config }) =>
      createDiagnostic(
        sourceFile,
        getPropertyByName(config, "access") ?? config,
        RULE_NAME,
        'Only other contexts can call a query with access: "internal", but no contract() offers its schema.',
        "Add the schema to the methods of contract() in index.ts, or choose who may call the query.",
      ),
    ),
    ...findContextLoops(ctx).map(({ sourceFile, node, path }) =>
      createDiagnostic(
        sourceFile,
        node,
        RULE_NAME,
        `Contexts call each other in a loop: ${path.join(" → ")}.`,
        "Let one of them react to an event of the other instead, or move what both need to one context.",
      ),
    ),
  ];
};
