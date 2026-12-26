#!/usr/bin/env node

import { relative } from "node:path";
import { runBuildCommand } from "./commands/build";
import { runCheckCommand } from "./commands/check";
import { runDevCommand } from "./commands/dev";
import { runNewCommand, SCAFFOLD_KINDS } from "./commands/new";
import { runRpcTypesCommand } from "./commands/rpc-types";
import { CLI_VERSION } from "./index";

function printHelp(): void {
  process.stdout.write(
    [
      `fuchsia v${CLI_VERSION}`,
      "",
      "Usage:",
      "  fuchsia new app <name>",
      "  fuchsia new context <name>",
      `  fuchsia new <${SCAFFOLD_KINDS.join("|")}> <context>/<name>`,
      "  fuchsia new agents",
      "  fuchsia dev [--port <port>]",
      "  fuchsia check",
      "  fuchsia build [--out <dir>]",
      "  fuchsia rpc-types --out <file>",
      "  fuchsia --version",
      "  fuchsia --help",
      "",
    ].join("\n"),
  );
}

function parseDevPort(args: readonly string[]): number | undefined {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--port" || arg === "-p") {
      const value = args[index + 1];
      const parsed = Number(value);
      if (!value || !Number.isInteger(parsed) || parsed < 0) {
        throw new Error(`Invalid port "${value ?? ""}". Expected a non-negative integer.`);
      }
      return parsed;
    }
  }
  return undefined;
}

function parseOut(args: readonly string[]): string | undefined {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--out") {
      const value = args[index + 1];
      if (!value || value.startsWith("-")) {
        throw new Error('Missing path after "--out".');
      }
      return value;
    }
  }
  return undefined;
}

async function main(argv: readonly string[]): Promise<void> {
  const [command, ...rest] = argv;

  if (command === "--version" || command === "-v") {
    process.stdout.write(`${CLI_VERSION}\n`);
    return;
  }

  if (!command || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  if (command === "new") {
    const result = runNewCommand(rest, process.cwd());
    for (const file of result.createdFiles) {
      process.stdout.write(`created ${file}\n`);
    }
    return;
  }

  if (command === "dev") {
    const port = parseDevPort(rest);
    const handle = await runDevCommand(process.cwd(), port !== undefined ? { port } : {});
    await new Promise<void>((resolvePromise) => {
      const shutdown = (): void => {
        void handle.stop().finally(() => {
          resolvePromise();
        });
      };
      process.once("SIGINT", shutdown);
      process.once("SIGTERM", shutdown);
    });
    return;
  }

  if (command === "check") {
    const result = await runCheckCommand(process.cwd());
    for (const diag of result.diagnostics) {
      const location = diag.line ? `:${diag.line}:${diag.column ?? 1}` : "";
      process.stderr.write(
        `${diag.file}${location} [${diag.rule}] ${diag.message}\n  fix: ${diag.fix}\n`,
      );
    }
    for (const failure of result.examples.failures) {
      process.stderr.write(
        `${failure.operationName} (${failure.exampleName}): ${failure.message}\n`,
      );
    }
    for (const { operationName, error } of result.examples.uncoveredErrors) {
      process.stderr.write(
        `warning: no example on "${operationName}" expects its declared error "${error}"\n`,
      );
    }
    for (const pageName of result.skippedPages) {
      process.stderr.write(
        `warning: skipped the examples of "${pageName}"; run view pages with runExamples() and your renderer\n`,
      );
    }
    if (!result.ok) {
      process.exitCode = 1;
      return;
    }
    process.stdout.write(
      `Check passed: ${result.examples.passed}/${result.examples.total} examples passed\n`,
    );
    return;
  }

  if (command === "build") {
    const outDir = parseOut(rest);
    const result = runBuildCommand(
      process.cwd(),
      outDir !== undefined ? { outDir } : {},
    );
    const outLabel = relative(process.cwd(), result.outDir) || "dist";
    process.stdout.write(
      `Built ${result.emittedFiles.length} file(s), ${result.copiedAssets.length} asset(s), ${result.copiedTemplates.length} template(s) -> ${outLabel}\n`,
    );
    return;
  }

  if (command === "rpc-types") {
    const outFile = parseOut(rest);
    if (outFile === undefined) {
      throw new Error("Usage: fuchsia rpc-types --out <file>");
    }
    const result = await runRpcTypesCommand(process.cwd(), outFile);
    process.stdout.write(
      `Wrote the types of ${result.operationCount} operation(s) -> ${relative(process.cwd(), result.outFile)}\n`,
    );
    return;
  }

  process.stderr.write(`Unknown command: ${command}\n`);
  printHelp();
  process.exitCode = 1;
}

main(process.argv.slice(2)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
