import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { CONTEXT_FOLDERS } from "@fuchsiajs/core";

const KEBAB_CASE_PATTERN = /^[a-z][a-z0-9-]*$/;

export type ScaffoldOperationKind = "command" | "query";

export interface ScaffoldResult {
  readonly createdFiles: readonly string[];
}

function assertKebabCase(value: string, label: string): string {
  if (!KEBAB_CASE_PATTERN.test(value)) {
    throw new Error(
      `Invalid ${label} "${value}". Expected kebab-case matching /^[a-z][a-z0-9-]*$/.`,
    );
  }
  return value;
}

function writeIfMissing(filePath: string, content: string, created: string[], root: string): void {
  if (existsSync(filePath)) {
    return;
  }
  writeFileSync(filePath, content, "utf8");
  created.push(relative(root, filePath));
}

function renderOperationTemplate(kind: ScaffoldOperationKind): string {
  return [
    `import { ${kind}, t } from "@fuchsiajs/core";`,
    "",
    `export default ${kind}({`,
    `  access: "public",`,
    `  input: t.object({}),`,
    `  output: t.object({ ok: t.boolean() }),`,
    `  errors: {},`,
    `  uses: {},`,
    `  async run({ ok }) {`,
    `    return ok({ ok: true });`,
    `  },`,
    `  examples: [`,
    `    {`,
    `      name: "default",`,
    `      input: {},`,
    `      expect: { output: { ok: true } },`,
    `    },`,
    `  ],`,
    `});`,
    "",
  ].join("\n");
}

function parseOperationTarget(args: readonly string[]): {
  readonly contextName: string;
  readonly operationName: string;
} {
  const [first, second] = args;
  if (!first) {
    throw new Error("Missing operation target. Expected <context>/<name> or <context> <name>.");
  }

  if (second) {
    return {
      contextName: assertKebabCase(first, "context name"),
      operationName: assertKebabCase(second, "operation name"),
    };
  }

  const slashIndex = first.indexOf("/");
  if (slashIndex <= 0 || slashIndex === first.length - 1) {
    throw new Error(
      `Invalid operation target "${first}". Expected <context>/<name> or <context> <name>.`,
    );
  }

  const contextName = first.slice(0, slashIndex);
  const operationName = first.slice(slashIndex + 1);
  return {
    contextName: assertKebabCase(contextName, "context name"),
    operationName: assertKebabCase(operationName, "operation name"),
  };
}

export function scaffoldContext(projectRoot: string, rawContextName: string): ScaffoldResult {
  const contextName = assertKebabCase(rawContextName, "context name");
  const contextDir = join(projectRoot, "src/contexts", contextName);
  const createdFiles: string[] = [];

  for (const folder of CONTEXT_FOLDERS) {
    mkdirSync(join(contextDir, folder), { recursive: true });
  }

  writeIfMissing(join(contextDir, "events.ts"), "export {};\n", createdFiles, projectRoot);

  return { createdFiles };
}

export function scaffoldOperation(
  projectRoot: string,
  kind: ScaffoldOperationKind,
  rawContextName: string,
  rawOperationName: string,
): ScaffoldResult {
  const contextName = assertKebabCase(rawContextName, "context name");
  const operationName = assertKebabCase(rawOperationName, "operation name");
  const operationsDir = join(projectRoot, "src/contexts", contextName, "operations");
  const filePath = join(operationsDir, `${operationName}.op.ts`);

  if (existsSync(filePath)) {
    throw new Error(`Operation file "${relative(projectRoot, filePath)}" already exists.`);
  }

  mkdirSync(operationsDir, { recursive: true });
  writeFileSync(filePath, renderOperationTemplate(kind), "utf8");

  return { createdFiles: [relative(projectRoot, filePath)] };
}

export function runNewCommand(args: readonly string[], projectRoot: string): ScaffoldResult {
  const [subcommand, ...rest] = args;

  if (subcommand === "context") {
    const [contextName] = rest;
    if (!contextName) {
      throw new Error("Missing context name. Usage: fuchsia new context <name>");
    }
    return scaffoldContext(projectRoot, contextName);
  }

  if (subcommand === "command" || subcommand === "query") {
    const { contextName, operationName } = parseOperationTarget(rest);
    return scaffoldOperation(projectRoot, subcommand, contextName, operationName);
  }

  throw new Error(
    `Unknown "new" target "${subcommand ?? ""}". Expected "context", "command", or "query".`,
  );
}
