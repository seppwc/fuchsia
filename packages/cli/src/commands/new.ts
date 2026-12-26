import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { CONTEXT_FOLDERS, ContextLayout } from "fuchsiajs";
import { renderApp } from "./app-template";
import {
  AGENTS_GUIDE,
  renderScaffold,
  SCAFFOLD_KINDS,
  type ScaffoldKind,
} from "./scaffold-templates";

export { SCAFFOLD_KINDS, type ScaffoldKind } from "./scaffold-templates";

const KEBAB_CASE_PATTERN = /^[a-z][a-z0-9-]*$/;

export interface ScaffoldResult {
  readonly createdFiles: readonly string[];
}

interface NewFile {
  readonly path: string;
  readonly content: string;
}

function assertKebabCase(value: string, label: string): string {
  if (!KEBAB_CASE_PATTERN.test(value)) {
    throw new Error(
      `Invalid ${label} "${value}". Expected kebab-case matching /^[a-z][a-z0-9-]*$/.`,
    );
  }
  return value;
}

/** Writes all files, or none if one of them exists. */
function createFiles(
  projectRoot: string,
  files: readonly NewFile[],
): ScaffoldResult {
  for (const { path } of files) {
    if (existsSync(path)) {
      throw new Error(`File "${relative(projectRoot, path)}" already exists.`);
    }
  }
  for (const { path, content } of files) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, "utf8");
  }
  return { createdFiles: files.map(({ path }) => relative(projectRoot, path)) };
}

function scaffoldApp(parentDir: string, rawAppName: string): ScaffoldResult {
  const appName = assertKebabCase(rawAppName, "app name");
  const appDir = join(parentDir, appName);
  if (existsSync(appDir) && readdirSync(appDir).length > 0) {
    throw new Error(`Directory "${appName}" is not empty.`);
  }
  const files = [...renderApp(appName), { path: "AGENTS.md", content: AGENTS_GUIDE }];
  return createFiles(
    parentDir,
    files.map(({ path, content }) => ({ path: join(appDir, path), content })),
  );
}

function scaffoldContext(
  projectRoot: string,
  rawContextName: string,
): ScaffoldResult {
  const contextName = assertKebabCase(rawContextName, "context name");
  const contextDir = join(projectRoot, "src/contexts", contextName);
  for (const folder of CONTEXT_FOLDERS) {
    mkdirSync(join(contextDir, folder), { recursive: true });
  }

  const eventsPath = join(contextDir, "events.ts");
  return existsSync(eventsPath)
    ? { createdFiles: [] }
    : createFiles(projectRoot, [{ path: eventsPath, content: "export {};\n" }]);
}

function scaffoldInContext(
  projectRoot: string,
  kind: ScaffoldKind,
  target: string,
): ScaffoldResult {
  const [rawContextName = "", rawName = "", ...rest] = target.split("/");
  if (rest.length > 0) {
    throw new Error(`Invalid target "${target}". Expected <context>/<name>.`);
  }
  const contextName = assertKebabCase(rawContextName, "context name");
  const name = assertKebabCase(rawName, `${kind} name`);
  const contextDir = join(projectRoot, "src/contexts", contextName);
  const files = renderScaffold(kind, name);
  for (const { path } of files) {
    const file = ContextLayout.classify(`${contextName}/${path}`);
    if (file.kind === "misplaced") {
      throw new Error(`Cannot create "${path}". ${file.reason}`);
    }
  }
  return createFiles(
    projectRoot,
    files.map(({ path, content }) => ({
      path: join(contextDir, path),
      content,
    })),
  );
}

function isScaffoldKind(value: string | undefined): value is ScaffoldKind {
  return SCAFFOLD_KINDS.some((kind) => kind === value);
}

/** Runs `fuchsia new <kind> <target>`. */
export function runNewCommand(
  args: readonly string[],
  projectRoot: string,
): ScaffoldResult {
  const [kind, target, ...rest] = args;
  if (kind === "agents") {
    return createFiles(projectRoot, [
      { path: join(projectRoot, "AGENTS.md"), content: AGENTS_GUIDE },
    ]);
  }

  const takesName = kind === "app" || kind === "context";
  const expectedTarget = takesName ? "<name>" : "<context>/<name>";
  if (!takesName && !isScaffoldKind(kind)) {
    throw new Error(
      `Unknown "new" target "${kind ?? ""}". Expected one of: app, context, ${SCAFFOLD_KINDS.join(", ")}, agents.`,
    );
  }
  if (!target || rest.length > 0) {
    throw new Error(`Usage: fuchsia new ${kind} ${expectedTarget}`);
  }
  switch (kind) {
    case "app":
      return scaffoldApp(projectRoot, target);
    case "context":
      return scaffoldContext(projectRoot, target);
    default:
      return scaffoldInContext(projectRoot, kind, target);
  }
}
