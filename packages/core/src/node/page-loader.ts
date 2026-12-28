import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { PageDefinition } from "../application/pages/page";
import { SiteLayout } from "../layout/site-layout";
import { importPage, isExisting } from "./definition-importer";

/**
 * Imports the pages in `src/pages/`, keyed by name in camelCase. Rejects if a module
 * is not where the layout expects it, rather than skipping it.
 */
export async function loadPages(
  pagesDir: string,
): Promise<Readonly<Record<string, PageDefinition>>> {
  const rootDir = resolve(pagesDir);
  if (!(await isExisting(rootDir, "directory"))) {
    throw new Error(`Pages directory "${rootDir}" does not exist.`);
  }

  const pages: Record<string, PageDefinition> = {};
  for (const path of (await readdir(rootDir, { recursive: true })).sort()) {
    const filePath = join(rootDir, path);
    const file = SiteLayout.classify(path);
    if (file.kind === "misplaced") {
      throw new Error(`Unexpected file "${filePath}". ${file.reason}`);
    }
    if (file.kind === "entry") {
      pages[file.name] = await importPage(filePath, file.exportName);
    }
  }
  return pages;
}
