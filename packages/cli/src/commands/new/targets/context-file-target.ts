import { join } from "node:path";
import { ContextLayout } from "fuchsiajs";
import {
  renderScaffold,
  type ScaffoldKind,
} from "../templates/scaffold-templates";
import { createFiles, type ScaffoldResult } from "./create-files";
import {
  assertKebabCase,
  requireSingleArgument,
  type NewTarget,
} from "./new-target";

/** A definition inside a context, such as a command or a port. */
export class ContextFileTarget implements NewTarget {
  constructor(readonly kind: ScaffoldKind) {}

  create(projectRoot: string, args: readonly string[]): ScaffoldResult {
    const target = requireSingleArgument(args, `${this.kind} <context>/<name>`);
    const [rawContextName = "", rawName = "", ...rest] = target.split("/");
    if (rest.length > 0) {
      throw new Error(`Invalid target "${target}". Expected <context>/<name>.`);
    }
    const contextName = assertKebabCase(rawContextName, "context name");
    const name = assertKebabCase(rawName, `${this.kind} name`);
    const contextDir = join(projectRoot, "src/contexts", contextName);
    const files = renderScaffold(this.kind, name);
    for (const { path } of files) {
      const file = ContextLayout.classify(`${contextName}/${path}`);
      if (file.kind === "misplaced") {
        throw new Error(`Cannot create "${path}". ${file.reason}`);
      }
    }
    return createFiles(
      projectRoot,
      files.map(({ path, content }) => ({
        path: join(contextDir, path),
        content,
      })),
    );
  }
}
