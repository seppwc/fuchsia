import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { CONTEXT_FOLDERS } from "fuchsiajs/internal";
import { createFiles, type ScaffoldResult } from "./create-files";
import {
  assertKebabCase,
  requireSingleArgument,
  type NewTarget,
} from "./new-target";

export class ContextTarget implements NewTarget {
  readonly kind = "context";

  create(projectRoot: string, args: readonly string[]): ScaffoldResult {
    const contextName = assertKebabCase(
      requireSingleArgument(args, "context <name>"),
      "context name",
    );
    const contextDir = join(projectRoot, "src/contexts", contextName);
    for (const folder of CONTEXT_FOLDERS) {
      mkdirSync(join(contextDir, folder), { recursive: true });
    }

    const eventsPath = join(contextDir, "events.ts");
    return existsSync(eventsPath)
      ? { createdFiles: [] }
      : createFiles(projectRoot, [
          { path: eventsPath, content: "export {};\n" },
        ]);
  }
}
