import { statSync } from "node:fs";
import { join } from "node:path";

/** In order of preference. An app that has a `server.ts` only describes itself in `app.ts`. */
const ENTRY_SOURCES = ["src/server.ts", "src/app.ts"];

/** Returns the path of the file that starts the app. */
export function findAppEntry(projectRoot: string): string {
  const entryPath = ENTRY_SOURCES.map((source) => join(projectRoot, source)).find((path) =>
    statSync(path, { throwIfNoEntry: false })?.isFile(),
  );
  if (entryPath === undefined) {
    throw new Error(`Could not find ${ENTRY_SOURCES.join(" or ")} in "${projectRoot}".`);
  }
  return entryPath;
}
