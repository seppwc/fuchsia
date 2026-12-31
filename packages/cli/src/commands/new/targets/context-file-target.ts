import { join } from "node:path";
import { ContextLayout } from "fuchsiajs/internal";
import {
  KINDS_WITH_FOLDERS,
  renderScaffold,
  type ScaffoldKind,
} from "../templates/scaffold-templates";
import { createFiles, type ScaffoldResult } from "./create-files";
import {
  assertKebabCase,
  requireSingleArgument,
  type NewTarget,
} from "./new-target";

interface ContextFileName {
  readonly contextName: string;
  readonly folderName: string | undefined;
  readonly name: string;
}

/** A definition inside a context, such as a command or a port. */
export class ContextFileTarget implements NewTarget {
  constructor(readonly kind: ScaffoldKind) {}

  create(projectRoot: string, args: readonly string[]): ScaffoldResult {
    const { contextName, folderName, name } = this.parseTarget(args);
    const contextDir = join(projectRoot, "src/contexts", contextName);
    const files = renderScaffold(
      this.kind,
      name,
      folderName === undefined ? undefined : { context: contextName, name: folderName },
    );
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

  private parseTarget(args: readonly string[]): ContextFileName {
    const canHaveFolder = KINDS_WITH_FOLDERS.includes(this.kind);
    const format = canHaveFolder ? "<context>/[<folder>/]<name>" : "<context>/<name>";
    const target = requireSingleArgument(args, `${this.kind} ${format}`);
    const [rawContextName = "", ...segments] = target.split("/");
    const rawName = segments.pop() ?? "";
    const [rawFolder, ...rest] = segments;
    if (rest.length > 0 || (rawFolder !== undefined && !canHaveFolder)) {
      throw new Error(`Invalid target "${target}". Expected ${format}.`);
    }
    return {
      contextName: assertKebabCase(rawContextName, "context name"),
      folderName: rawFolder === undefined ? undefined : assertKebabCase(rawFolder, "folder name"),
      name: assertKebabCase(rawName, `${this.kind} name`),
    };
  }
}
