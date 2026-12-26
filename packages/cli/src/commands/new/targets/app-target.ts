import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { renderApp } from "../templates/app-template";
import { AGENTS_GUIDE } from "../templates/scaffold-templates";
import { createFiles, type ScaffoldResult } from "./create-files";
import {
  assertKebabCase,
  requireSingleArgument,
  type NewTarget,
} from "./new-target";

export class AppTarget implements NewTarget {
  readonly kind = "app";

  create(parentDir: string, args: readonly string[]): ScaffoldResult {
    const appName = assertKebabCase(
      requireSingleArgument(args, "app <name>"),
      "app name",
    );
    const appDir = join(parentDir, appName);
    if (existsSync(appDir) && readdirSync(appDir).length > 0) {
      throw new Error(`Directory "${appName}" is not empty.`);
    }
    const files = [
      ...renderApp(appName),
      { path: "AGENTS.md", content: AGENTS_GUIDE },
    ];
    return createFiles(
      parentDir,
      files.map(({ path, content }) => ({ path: join(appDir, path), content })),
    );
  }
}
