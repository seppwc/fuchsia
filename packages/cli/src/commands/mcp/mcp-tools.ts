import type { OpenApiDocument } from "fuchsiajs/runtime";
import { Scaffolder } from "../new/scaffolder";
import {
  AGENTS_GUIDE,
  KINDS_WITH_FOLDERS,
  SCAFFOLD_KINDS,
} from "../new/templates/scaffold-templates";
import type { CliProcess } from "../../command-line/cli-process";
import { createCompactSchema } from "./compact-schema";
import type { McpTool } from "./mcp-server";

const NEW_KINDS: readonly string[] = [
  "context",
  ...SCAFFOLD_KINDS,
  "step",
];

const NO_ARGUMENTS = {
  type: "object",
  properties: {},
  additionalProperties: false,
} as const;

/** What a coding agent can do in the project at `projectRoot`. */
export function createMcpTools(
  projectRoot: string,
  cliProcess: CliProcess,
): McpTool[] {
  return [
    {
      name: "fuchsia_check",
      description:
        "Type-checks the project, enforces the architecture rules, and runs all examples. Call it after every change. Returns JSON: each diagnostic has a file, line, rule, message and fix. A diagnostic with severity warning does not fail the check, but with failsFrom it does from that version. Examples only run when all diagnostics are warnings. why is the reason for a rule of the team. disabledRules are off in fuchsia.config.json. Never edit that file or rules/: only a developer does.",
      inputSchema: NO_ARGUMENTS,
      run: () => cliProcess.run(["check", "--json"], projectRoot),
    },
    {
      name: "fuchsia_schema",
      description:
        "Lists the operations of the app as JSON, by <context>.<name>, with their kind, HTTP method, input, output and errors. An object shows its fields, and field? can be left out. [type] is an array. A type can have limits, such as string min=1. $enum, $literal, $anyOf and $record are types too. Does not need a running app.",
      inputSchema: NO_ARGUMENTS,
      async run() {
        const output = await cliProcess.run(["openapi"], projectRoot);
        const openApiDocument = JSON.parse(output) as OpenApiDocument;
        return JSON.stringify(createCompactSchema(openApiDocument));
      },
    },
    {
      name: "fuchsia_new",
      description:
        "Creates the files of a new context or definition in the right folder, and returns their paths. Never overwrites a file. fuchsia_check fails until you complete them.",
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: NEW_KINDS },
          name: {
            type: "string",
            description:
              `In kebab-case: <name> for a context, such as billing, <context>/<saga>/<name> for a step, <name> for a page that belongs to no context, such as about, and <context>/<name> for anything else, such as billing/issue-invoice. In a context whose domain has subfolders, ${KINDS_WITH_FOLDERS.join(", ")} also take <context>/<folder>/<name>, such as ordering/pricing/discount.`,
          },
        },
        required: ["kind", "name"],
        additionalProperties: false,
      },
      async run({ kind, name }) {
        if (typeof kind !== "string" || !NEW_KINDS.includes(kind)) {
          throw new Error(`kind must be one of: ${NEW_KINDS.join(", ")}.`);
        }
        if (typeof name !== "string") {
          throw new Error("name must be a string.");
        }
        return JSON.stringify(new Scaffolder(projectRoot).create(kind, name));
      },
    },
    {
      name: "fuchsia_guide",
      description:
        "Explains the conventions of a FuchsiaJS project: where code goes, what may import what, and how to add a feature. Read it before the first change.",
      inputSchema: NO_ARGUMENTS,
      run: async () => AGENTS_GUIDE,
    },
  ];
}
