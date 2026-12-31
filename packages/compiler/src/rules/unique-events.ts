import { relative, sep } from "node:path";
import { ContextLayout } from "fuchsiajs/internal";
import ts from "typescript";
import type { CheckRule, RuleContext } from "../program";
import { createDiagnostic, forEachDescendant, getFrameworkFunctionName } from "./ast-helpers";

const RULE_NAME = "unique-events";

interface NamedEvent {
  readonly sourceFile: ts.SourceFile;
  readonly node: ts.Expression;
  readonly name: string;
}

/** Finds the events of a file in a context, also when their name comes from a constant. */
function findEvents(sourceFile: ts.SourceFile, ctx: RuleContext): NamedEvent[] {
  if (!ContextLayout.parseLocation(sourceFile.fileName, ctx.projectRoot)) {
    return [];
  }
  const events: NamedEvent[] = [];
  forEachDescendant(sourceFile, (node) => {
    if (!ts.isCallExpression(node) || getFrameworkFunctionName(node.expression, ctx) !== "event") {
      return;
    }
    const [nameArgument] = node.arguments;
    const nameType = nameArgument && ctx.checker.getTypeAtLocation(nameArgument);
    if (nameArgument && nameType?.isStringLiteral()) {
      events.push({ sourceFile, node: nameArgument, name: nameType.value });
    }
  });
  return events;
}

/** Events are delivered by name, so two with the same name would reach each other's subscribers. */
export const uniqueEventsRule: CheckRule = (ctx) => {
  const firstByName = new Map<string, NamedEvent>();
  return ctx.sourceFiles
    .flatMap((sourceFile) => findEvents(sourceFile, ctx))
    .flatMap((event) => {
      const first = firstByName.get(event.name);
      if (!first) {
        firstByName.set(event.name, event);
        return [];
      }
      const firstPath = relative(ctx.projectRoot, first.sourceFile.fileName).split(sep).join("/");
      return [
        createDiagnostic(
          event.sourceFile,
          event.node,
          RULE_NAME,
          `Another event is named "${event.name}", in ${firstPath}. Events are delivered by name, so the subscribers of one would run for the other.`,
          `Give one of them a name that says what it is about, such as "OrderCancelled" instead of "Cancelled".`,
        ),
      ];
    });
};
