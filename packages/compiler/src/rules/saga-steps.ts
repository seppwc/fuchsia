import { ContextLayout } from "fuchsiajs/internal";
import ts from "typescript";
import type { CheckRule, Diagnostic, RuleContext } from "../program";
import {
  createDiagnostic,
  findDefinitions,
  getPropertyByName,
  resolveSymbol,
  unwrapExpression,
  type Definition,
} from "./ast-helpers";

const RULE_NAME = "saga-steps";
const LIST_FIX =
  "Write the steps as an array of names imported from the steps/ folder of this saga, such as steps: [reserveStock, chargeCard].";

interface StepList {
  /** Files in the steps/ folder of the saga that its list refers to. */
  readonly stepFiles: readonly string[];
  readonly diagnostics: readonly Diagnostic[];
}

function sagaOf(filePath: string): string | null {
  const parsed = ContextLayout.parseSagaPath(filePath) ?? ContextLayout.parseStepPath(filePath);
  return parsed && `${parsed.context}.${parsed.saga}`;
}

function getListedSteps({ config }: Definition): ts.NodeArray<ts.Expression> | null {
  const property = getPropertyByName(config, "steps");
  if (!property || !ts.isPropertyAssignment(property)) {
    return null;
  }
  const list = unwrapExpression(property.initializer);
  return ts.isArrayLiteralExpression(list) && list.elements.length > 0 ? list.elements : null;
}

function findDeclaringFile(element: ts.Expression, { checker }: RuleContext): string | undefined {
  const symbol = resolveSymbol(checker.getSymbolAtLocation(element), checker);
  return symbol?.declarations?.[0]?.getSourceFile().fileName;
}

function readStepList(
  sourceFile: ts.SourceFile,
  definition: Definition,
  ctx: RuleContext,
): StepList {
  const elements = getListedSteps(definition);
  if (!elements) {
    const node = getPropertyByName(definition.config, "steps") ?? definition.config;
    const message = "saga() must list at least one step inline.";
    return {
      stepFiles: [],
      diagnostics: [createDiagnostic(sourceFile, node, RULE_NAME, message, LIST_FIX)],
    };
  }

  const saga = sagaOf(sourceFile.fileName);
  const stepFiles: string[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const element of elements) {
    const file = findDeclaringFile(element, ctx);
    if (file && ContextLayout.parseStepPath(file) && sagaOf(file) === saga) {
      stepFiles.push(file);
      continue;
    }
    const message = `"${element.getText(sourceFile)}" is not a step in the steps/ folder of this saga.`;
    diagnostics.push(createDiagnostic(sourceFile, element, RULE_NAME, message, LIST_FIX));
  }
  return { stepFiles, diagnostics };
}

/** A saga runs exactly the steps in its folder, so a step cannot be forgotten or shared. */
export const sagaStepsRule: CheckRule = (ctx) => {
  const lists = ctx.sourceFiles
    .filter(({ fileName }) => ContextLayout.parseSagaPath(fileName) !== null)
    .flatMap((sourceFile) =>
      findDefinitions(sourceFile, ["saga"], ctx).map((definition) =>
        readStepList(sourceFile, definition, ctx),
      ),
    );
  const listedFiles = new Set(lists.flatMap(({ stepFiles }) => stepFiles));
  const unlistedSteps = ctx.sourceFiles.filter(
    ({ fileName }) => ContextLayout.parseStepPath(fileName) !== null && !listedFiles.has(fileName),
  );

  return [
    ...lists.flatMap(({ diagnostics }) => diagnostics),
    ...unlistedSteps.map((sourceFile) =>
      createDiagnostic(
        sourceFile,
        sourceFile,
        RULE_NAME,
        "No saga runs this step.",
        "Add it to the steps of the saga in the folder above, in the position in which it must run, or delete the file.",
      ),
    ),
  ];
};
