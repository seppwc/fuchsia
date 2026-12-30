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
  if (ImportAliases.toSourcePath(specifier) === null || !parentUrl?.startsWith("file:")) {
    return null;
  }
  const projectRoot = findProjectRoot(fileURLToPath(parentUrl));
  if (projectRoot === null) {
    return null;
  }
  const sourceDir = join(projectRoot, "src");
  const sourceFile = ImportAliases.toSourceFile(specifier, (path) => existsSync(join(sourceDir, path)));
  return sourceFile && pathToFileURL(join(sourceDir, sourceFile)).href;
}

/** A `resolve` hook of Node.js. It returns what `nextResolve` does, which can be a promise. */
export function resolve<Context extends ResolveContext, Result>(
  specifier: string,
  context: Context,
  nextResolve: (specifier: string, context: Context) => Result,
): Result {
  return nextResolve(resolveAlias(specifier, context.parentURL) ?? specifier, context);
}
