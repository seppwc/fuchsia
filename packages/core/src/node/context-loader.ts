import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ContextLayout } from "../layout/layout";
import { isOperation, type OperationDefinition } from "../application/operations/operation";
import { isPage, type PageDefinition } from "../application/pages/page";
import { isSaga, type SagaDefinition } from "../application/sagas/saga";
import { isSubscriber, type SubscriberDefinition } from "../application/subscribers/subscriber";
import { resolveTemplatePath } from "./template-file";

/** Everything is keyed by `<context>.<name>`, in camelCase. */
export interface LoadedContexts {
  readonly operations: Readonly<Record<string, OperationDefinition>>;
  readonly pages: Readonly<Record<string, PageDefinition>>;
  readonly subscribers: Readonly<Record<string, SubscriberDefinition>>;
  readonly sagas: Readonly<Record<string, SagaDefinition>>;
}

async function isExisting(path: string, kind: "file" | "directory"): Promise<boolean> {
  const stats = await stat(path).catch(() => null);
  return kind === "file" ? stats?.isFile() === true : stats?.isDirectory() === true;
}

async function importDefinition<T>(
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

async function importPage(filePath: string, exportName: string): Promise<PageDefinition> {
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

/**
 * Imports every operation, page, subscriber, and saga under `contextsDir`. Rejects if a
 * module is not where the context layout expects it, rather than skipping it.
 */
export async function loadContexts(contextsDir: string): Promise<LoadedContexts> {
  const rootDir = resolve(contextsDir);
  if (!(await isExisting(rootDir, "directory"))) {
    throw new Error(`Contexts directory "${rootDir}" does not exist.`);
  }

  const operations: Record<string, OperationDefinition> = {};
  const pages: Record<string, PageDefinition> = {};
  const subscribers: Record<string, SubscriberDefinition> = {};
  const sagas: Record<string, SagaDefinition> = {};

  for (const path of (await readdir(rootDir, { recursive: true })).sort()) {
    const filePath = join(rootDir, path);
    const file = ContextLayout.classify(path);
    if (file.kind === "misplaced") {
      throw new Error(`Unexpected file "${filePath}". ${file.reason}`);
    }
    if (file.kind === "support") {
      continue;
    }

    switch (file.entry) {
      case "operation":
        operations[file.name] = await importDefinition(
          filePath,
          file.exportName,
          isOperation,
          "command() or query()",
        );
        break;
      case "page":
        pages[file.name] = await importPage(filePath, file.exportName);
        break;
      case "subscriber":
        subscribers[file.name] = await importDefinition(
          filePath,
          file.exportName,
          isSubscriber,
          "subscriber()",
        );
        break;
      case "saga":
        sagas[file.name] = await importDefinition(filePath, file.exportName, isSaga, "saga()");
        break;
    }
  }

  return { operations, pages, subscribers, sagas };
}

/** Loads contexts from a directory, or completes ones that are already loaded. */
export async function resolveContexts(
  contexts: URL | Partial<LoadedContexts>,
): Promise<LoadedContexts> {
  if (contexts instanceof URL) {
    return loadContexts(fileURLToPath(contexts));
  }
  const { operations = {}, pages = {}, subscribers = {}, sagas = {} } = contexts;
  return { operations, pages, subscribers, sagas };
}
