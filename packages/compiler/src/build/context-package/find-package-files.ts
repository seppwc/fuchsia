import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { ContextLayout } from "fuchsiajs/internal";
import ts from "typescript";
import { findModuleReferences } from "../../rules/ast-helpers";
import { isWithin } from "../output-directory";
import { JAVASCRIPT_FILE, listSourceFiles, TYPESCRIPT_FILE } from "../source-files";

export const PACKAGE_SOURCE = "package.ts";

export interface PackageSource {
  readonly projectRoot: string;
  readonly sourceDir: string;
  /** The folder of the context, such as `order-desk`. */
  readonly context: string;
  readonly compilerOptions: ts.CompilerOptions;
}

function isModule(file: string): boolean {
  return TYPESCRIPT_FILE.test(file) || JAVASCRIPT_FILE.test(file);
}

/** An app does not find `.adapter.ts` files in a package, so they are only in it if it imports them. */
function findContextFiles({ sourceDir, context }: PackageSource): string[] {
  const contextsDir = join(sourceDir, "contexts");
  const contextDir = join(contextsDir, context);
  if (!existsSync(join(contextDir, PACKAGE_SOURCE))) {
    throw new Error(
      `Could not find src/contexts/${context}/${PACKAGE_SOURCE}, which describes the package with contextPackage().`,
    );
  }
  return listSourceFiles(contextDir).filter((filePath) => {
    const path = relative(contextsDir, filePath);
    const file = ContextLayout.classify(path);
    if (file.kind === "misplaced") {
      throw new Error(`Unexpected file "${filePath}". ${file.reason}`);
    }
    return !ContextLayout.isAdapterFile(path);
  });
}

function findImportedFiles(filePath: string, compilerOptions: ts.CompilerOptions): string[] {
  const source = readFileSync(filePath, "utf8");
  const sourceFile = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true);
  return findModuleReferences(sourceFile).flatMap(({ specifier }) => {
    const resolved =
      specifier === null
        ? undefined
        : ts.resolveModuleName(specifier, filePath, compilerOptions, ts.sys).resolvedModule;
    return resolved && !resolved.isExternalLibraryImport ? [resolved.resolvedFileName] : [];
  });
}

function assertMayBePackaged(
  imported: string,
  importer: string,
  { projectRoot, sourceDir, context }: PackageSource,
): void {
  const importerPath = relative(projectRoot, importer).split(sep).join("/");
  if (!isWithin(sourceDir, imported)) {
    throw new Error(
      `"${importerPath}" imports "${imported}", which is outside src/, so the package cannot contain it.`,
    );
  }
  const [folder, otherContext] = relative(sourceDir, imported).split(sep);
  if (folder === "contexts" && otherContext !== context) {
    throw new Error(
      `"${importerPath}" imports the context "${otherContext}", which is not in the package. Declare a port, and add it to requires in ${PACKAGE_SOURCE}.`,
    );
  }
}

/** Finds the files of a context, and those that they import from the rest of `src/`. */
export function findPackageFiles(packageSource: PackageSource): string[] {
  const found = new Set(findContextFiles(packageSource));
  // Files that are added while this runs are visited too.
  for (const filePath of found) {
    if (!isModule(filePath)) {
      continue;
    }
    for (const imported of findImportedFiles(filePath, packageSource.compilerOptions)) {
      assertMayBePackaged(imported, filePath, packageSource);
      found.add(imported);
    }
  }
  return [...found].sort();
}
