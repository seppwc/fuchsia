import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ImportAliases } from "fuchsiajs";

interface ResolveContext {
  readonly parentURL?: string;
}

/** The nearest folder above a file with a `package.json`. */
function findProjectRoot(filePath: string): string | null {
  const dir = dirname(filePath);
  if (dir === filePath) {
    return null;
  }
  return existsSync(join(dir, "package.json")) ? dir : findProjectRoot(dir);
}

function resolveAlias(specifier: string, parentUrl: string | undefined): string | null {
  const sourcePath = ImportAliases.toSourcePath(specifier);
  if (sourcePath === null || !parentUrl?.startsWith("file:")) {
    return null;
  }
  const projectRoot = findProjectRoot(fileURLToPath(parentUrl));
  return projectRoot && pathToFileURL(join(projectRoot, "src", sourcePath)).href;
}

/** A `resolve` hook of Node.js. It returns what `nextResolve` does, which can be a promise. */
export function resolve<Context extends ResolveContext, Result>(
  specifier: string,
  context: Context,
  nextResolve: (specifier: string, context: Context) => Result,
): Result {
  return nextResolve(resolveAlias(specifier, context.parentURL) ?? specifier, context);
}
