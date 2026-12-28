import { join } from "node:path";
import { renderStep } from "../templates/scaffold-templates";
import { createFiles, type ScaffoldResult } from "./create-files";
import {
  assertKebabCase,
  requireSingleArgument,
  type NewTarget,
} from "./new-target";

/** A step of a saga. */
export class StepTarget implements NewTarget {
  readonly kind = "step";

  create(projectRoot: string, args: readonly string[]): ScaffoldResult {
    const target = requireSingleArgument(args, "step <context>/<saga>/<name>");
    const [rawContextName = "", rawSagaName = "", rawName = "", ...rest] =
      target.split("/");
    if (rest.length > 0) {
      throw new Error(
        `Invalid target "${target}". Expected <context>/<saga>/<name>.`,
      );
    }
    const contextName = assertKebabCase(rawContextName, "context name");
    const sagaName = assertKebabCase(rawSagaName, "saga name");
    const { path, content } = renderStep(
      sagaName,
      assertKebabCase(rawName, "step name"),
    );
    return createFiles(projectRoot, [
      {
        path: join(projectRoot, "src/contexts", contextName, path),
        content,
      },
    ]);
  }
}
