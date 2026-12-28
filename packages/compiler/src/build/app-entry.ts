import { statSync } from "node:fs";
import { join } from "node:path";

const ENTRY_SOURCE = "src/server.ts";

/** Returns the path of the file that starts the app. */
export function findAppEntry(projectRoot: string): string {
  const entryPath = join(projectRoot, ENTRY_SOURCE);
  if (!statSync(entryPath, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Could not find ${ENTRY_SOURCE} in "${projectRoot}".`);
  }
  return entryPath;
}
