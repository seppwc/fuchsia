import { stat } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { isPage, type PageDefinition } from "../application/pages/page";
import { resolveTemplatePath } from "./template-file";

export async function isExisting(path: string, kind: "file" | "directory"): Promise<boolean> {
  const stats = await stat(path).catch(() => null);
  return kind === "file" ? stats?.isFile() === true : stats?.isDirectory() === true;
}

export async function importDefinition<T>(
  filePath: string,
  exportName: string,
  isExpected: (value: unknown) => value is T,
  expected: string,
): Promise<T> {
  const exports = (await import(pathToFileURL(filePath).href)) as Record<string, unknown>;
  const definition = exports[exportName];
  if (!isExpected(definition) || Object.keys(exports).length > 1) {
    throw new Error(
      `"${filePath}" must export only "${exportName}", defined with ${expected}.`,
    );
  }
  return definition;
}

export async function importPage(filePath: string, exportName: string): Promise<PageDefinition> {
  const page = await importDefinition(filePath, exportName, isPage, "page()");
  if (page.template === undefined) {
    return page;
  }

  const template = resolveTemplatePath(page.template, filePath);
  if (!(await isExisting(template, "file"))) {
    throw new Error(
      `Page "${filePath}" references template file "${template}", which does not exist.`,
    );
  }
  return Object.freeze({ ...page, template });
}
