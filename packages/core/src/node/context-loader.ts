import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ContextLayout } from "../application/layout";
import type { OperationDefinition } from "../application/operation";

export interface LoadedContexts {
  readonly operations: ReadonlyMap<string, OperationDefinition>;
  readonly pages: ReadonlyMap<string, unknown>;
  readonly policies: readonly unknown[];
}

function isOperationDefinition(value: unknown): value is OperationDefinition {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.kind === "command" || candidate.kind === "query") &&
    typeof candidate.run === "function" &&
    candidate.input !== undefined &&
    candidate.output !== undefined
  );
}

function extractOperation(
  moduleExports: Record<string, unknown>,
  filePath: string,
): OperationDefinition {
  if (isOperationDefinition(moduleExports.default)) {
    return moduleExports.default;
  }

  const namedOperations: Array<readonly [string, OperationDefinition]> = [];
  for (const [exportName, exported] of Object.entries(moduleExports)) {
    if (exportName !== "default" && isOperationDefinition(exported)) {
      namedOperations.push([exportName, exported]);
    }
  }

  if (namedOperations.length === 1) {
    return namedOperations[0]![1];
  }

  if (namedOperations.length > 1) {
    const names = namedOperations.map(([name]) => name).join(", ");
    throw new Error(
      `Operation file "${filePath}" exports multiple operations (${names}); export a single operation or use a default export.`,
    );
  }

  throw new Error(
    `Operation file "${filePath}" must export a command() or query() definition.`,
  );
}

async function directoryExists(dirPath: string): Promise<boolean> {
  try {
    const info = await stat(dirPath);
    return info.isDirectory();
  } catch {
    return false;
  }
}

export async function loadContexts(contextsDir: string): Promise<LoadedContexts> {
  const rootDir = resolve(contextsDir);
  if (!(await directoryExists(rootDir))) {
    throw new Error(`Contexts directory "${rootDir}" does not exist.`);
  }

  const contextEntries = await readdir(rootDir, { withFileTypes: true });
  const collectedOps: Array<readonly [string, OperationDefinition]> = [];

  for (const contextEntry of contextEntries) {
    if (!contextEntry.isDirectory()) {
      continue;
    }

    const opsDir = join(rootDir, contextEntry.name, "operations");
    if (!(await directoryExists(opsDir))) {
      continue;
    }

    const opEntries = await readdir(opsDir, { withFileTypes: true });
    for (const opEntry of opEntries) {
      if (!opEntry.isFile()) {
        continue;
      }

      const relativePath = `${contextEntry.name}/operations/${opEntry.name}`;
      const parsed = ContextLayout.parseOperationPath(relativePath);
      if (!parsed) {
        continue;
      }

      const fullPath = join(opsDir, opEntry.name);
      const mod = (await import(pathToFileURL(fullPath).href)) as Record<string, unknown>;
      const operation = extractOperation(mod, fullPath);
      collectedOps.push([parsed.rpcName, operation]);
    }
  }

  collectedOps.sort(([a], [b]) => a.localeCompare(b));

  return {
    operations: new Map(collectedOps),
    pages: new Map(),
    policies: [],
  };
}
