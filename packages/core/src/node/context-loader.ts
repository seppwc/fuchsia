import { readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ContextLayout } from "../application/layout";
import type { OperationDefinition } from "../application/operation";
import { isPage, type PageDefinition } from "../application/page";
import { isPolicy, type PolicyDefinition } from "../application/policy";
import { resolveTemplatePath } from "./template-file";

export interface LoadedContexts {
  readonly operations: ReadonlyMap<string, OperationDefinition>;
  readonly pages: ReadonlyMap<string, PageDefinition>;
  readonly policies: readonly PolicyDefinition[];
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

function extractSingleExport<T>(
  moduleExports: Record<string, unknown>,
  predicate: (value: unknown) => value is T,
  label: {
    readonly singular: string;
    readonly plural: string;
    readonly expected: string;
  },
  filePath: string,
): T {
  if (predicate(moduleExports.default)) {
    return moduleExports.default;
  }

  const namedExports: Array<readonly [string, T]> = [];
  for (const [exportName, exported] of Object.entries(moduleExports)) {
    if (exportName !== "default" && predicate(exported)) {
      namedExports.push([exportName, exported]);
    }
  }

  if (namedExports.length === 1) {
    return namedExports[0]![1];
  }

  if (namedExports.length > 1) {
    const names = namedExports.map(([name]) => name).join(", ");
    throw new Error(
      `${label.singular} file "${filePath}" exports multiple ${label.plural} (${names}); export a single ${label.singular.toLowerCase()} or use a default export.`,
    );
  }

  throw new Error(
    `${label.singular} file "${filePath}" must export ${label.expected}.`,
  );
}

function extractOperation(
  moduleExports: Record<string, unknown>,
  filePath: string,
): OperationDefinition {
  return extractSingleExport(
    moduleExports,
    isOperationDefinition,
    {
      singular: "Operation",
      plural: "operations",
      expected: "a command() or query() definition",
    },
    filePath,
  );
}

function extractPolicy(
  moduleExports: Record<string, unknown>,
  filePath: string,
): PolicyDefinition {
  return extractSingleExport(
    moduleExports,
    isPolicy,
    {
      singular: "Policy",
      plural: "policies",
      expected: "a policy() definition",
    },
    filePath,
  );
}

function extractPage(
  moduleExports: Record<string, unknown>,
  filePath: string,
): PageDefinition {
  return extractSingleExport(
    moduleExports,
    isPage,
    {
      singular: "Page",
      plural: "pages",
      expected: "a page() definition",
    },
    filePath,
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

async function fileExists(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    return info.isFile();
  } catch {
    return false;
  }
}

async function resolvePageTemplate(
  pageDef: PageDefinition,
  pageFile: string,
): Promise<PageDefinition> {
  if (pageDef.template === undefined) {
    return pageDef;
  }

  const templatePath = resolveTemplatePath(pageDef.template, pageFile);
  if (!(await fileExists(templatePath))) {
    throw new Error(
      `Page "${pageFile}" references template file "${templatePath}", which does not exist.`,
    );
  }
  return Object.freeze({ ...pageDef, template: templatePath });
}

/**
 * Imports every operation, page, and policy under `contextsDir`. Page
 * `template` paths are resolved relative to their page file.
 */
export async function loadContexts(contextsDir: string): Promise<LoadedContexts> {
  const rootDir = resolve(contextsDir);
  if (!(await directoryExists(rootDir))) {
    throw new Error(`Contexts directory "${rootDir}" does not exist.`);
  }

  const contextEntries = await readdir(rootDir, { withFileTypes: true });
  const collectedOps: Array<readonly [string, OperationDefinition]> = [];
  const collectedPages: Array<readonly [string, PageDefinition]> = [];
  const collectedPolicies: Array<readonly [string, PolicyDefinition]> = [];

  for (const contextEntry of contextEntries) {
    if (!contextEntry.isDirectory()) {
      continue;
    }

    const opsDir = join(rootDir, contextEntry.name, "operations");
    if (await directoryExists(opsDir)) {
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

    const pagesDir = join(rootDir, contextEntry.name, "pages");
    if (await directoryExists(pagesDir)) {
      const pageEntries = await readdir(pagesDir, { withFileTypes: true });
      for (const pageEntry of pageEntries) {
        if (!pageEntry.isFile()) {
          continue;
        }

        const relativePath = `${contextEntry.name}/pages/${pageEntry.name}`;
        const parsedPage = ContextLayout.parsePagePath(relativePath);
        if (!parsedPage) {
          continue;
        }

        const fullPath = join(pagesDir, pageEntry.name);
        const mod = (await import(pathToFileURL(fullPath).href)) as Record<string, unknown>;
        const pageDef = await resolvePageTemplate(extractPage(mod, fullPath), fullPath);
        collectedPages.push([parsedPage.pageName, pageDef]);
      }
    }

    const policiesDir = join(rootDir, contextEntry.name, "policies");
    if (await directoryExists(policiesDir)) {
      const policyEntries = await readdir(policiesDir, { withFileTypes: true });
      for (const policyEntry of policyEntries) {
        if (!policyEntry.isFile()) {
          continue;
        }

        const relativePath = `${contextEntry.name}/policies/${policyEntry.name}`;
        const parsedPolicy = ContextLayout.parsePolicyPath(relativePath);
        if (!parsedPolicy) {
          continue;
        }

        const fullPath = join(policiesDir, policyEntry.name);
        const mod = (await import(pathToFileURL(fullPath).href)) as Record<string, unknown>;
        const policyDef = extractPolicy(mod, fullPath);
        collectedPolicies.push([parsedPolicy.policyName, policyDef]);
      }
    }
  }

  collectedOps.sort(([a], [b]) => a.localeCompare(b));
  collectedPages.sort(([a], [b]) => a.localeCompare(b));
  collectedPolicies.sort(([a], [b]) => a.localeCompare(b));

  return {
    operations: new Map(collectedOps),
    pages: new Map(collectedPages),
    policies: collectedPolicies.map(([, policyDef]) => policyDef),
  };
}
