import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ContextLayout } from "../layout/layout";
import { isContract, type ContractDefinition } from "../application/contracts/contract";
import { isOperation, type OperationDefinition } from "../application/operations/operation";
import type { PageDefinition } from "../application/pages/page";
import { isSaga, type SagaDefinition } from "../application/sagas/saga";
import { isSubscriber, type SubscriberDefinition } from "../application/subscribers/subscriber";
import { importDefinition, importPage, isExisting } from "./definition-importer";
import { loadPages } from "./page-loader";

/** Everything is keyed by `<context>.<name>`, in camelCase. Pages outside contexts have no context. */
export interface LoadedContexts {
  readonly operations: Readonly<Record<string, OperationDefinition>>;
  readonly pages: Readonly<Record<string, PageDefinition>>;
  readonly subscribers: Readonly<Record<string, SubscriberDefinition>>;
  readonly sagas: Readonly<Record<string, SagaDefinition>>;
  /** Keyed by the name of the context, in camelCase. */
  readonly contracts: Readonly<Record<string, ContractDefinition>>;
}

async function importContract(
  filePath: string,
  name: string,
  exportName: string,
): Promise<ContractDefinition> {
  const definition = await importDefinition(filePath, exportName, isContract, "contract()");
  if (definition.name !== name) {
    throw new Error(`The contract in "${filePath}" must be named "${name}", after its context.`);
  }
  return definition;
}

/**
 * Imports every operation, page, subscriber, saga, and contract under `contextsDir`. Rejects if a
 * file is not where the context layout expects it, rather than skipping it.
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
  const contracts: Record<string, ContractDefinition> = {};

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
      case "contract":
        contracts[file.name] = await importContract(filePath, file.name, file.exportName);
        break;
    }
  }

  return { operations, pages, subscribers, sagas, contracts };
}

/** Loads what an app consists of, unless it is already loaded. */
export async function resolveDefinitions({
  contexts,
  pages: sitePages = {},
}: {
  readonly contexts: URL | Partial<LoadedContexts>;
  readonly pages?: URL | LoadedContexts["pages"];
}): Promise<LoadedContexts> {
  const {
    operations = {},
    pages = {},
    subscribers = {},
    sagas = {},
    contracts = {},
  } = contexts instanceof URL ? await loadContexts(fileURLToPath(contexts)) : contexts;
  const loadedSitePages =
    sitePages instanceof URL ? await loadPages(fileURLToPath(sitePages)) : sitePages;
  return { operations, pages: { ...pages, ...loadedSitePages }, subscribers, sagas, contracts };
}
