import { readFileSync } from "node:fs";
import { join } from "node:path";

/** What an app is called, and which version of it runs. */
export interface AppInfo {
  readonly name: string;
  readonly version: string;
}

const DEFAULT_APP_INFO: AppInfo = { name: "FuchsiaJS app", version: "1.0.0" };

function readManifest(path: string): Readonly<Record<string, unknown>> {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Readonly<Record<string, unknown>>;
  } catch (error) {
    // A bundled app is often deployed without a package.json.
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {};
    }
    throw new Error(`Could not read "${path}".`, { cause: error });
  }
}

/** Reads the name and version from the `package.json` in a directory, with defaults for what is missing. */
export function readAppInfo(directory: string): AppInfo {
  const { name, version } = readManifest(join(directory, "package.json"));
  return {
    name: typeof name === "string" ? name : DEFAULT_APP_INFO.name,
    version: typeof version === "string" ? version : DEFAULT_APP_INFO.version,
  };
}
