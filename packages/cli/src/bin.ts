#!/usr/bin/env node

import { BuildCommand } from "./commands/build/build-command";
import { CheckCommand } from "./commands/check/check-command";
import { EXIT_FAILURE } from "./command-line/cli-command";
import { CommandLine } from "./command-line/command-line";
import { DevCommand } from "./commands/dev/dev-command";
import { CliProcess } from "./command-line/cli-process";
import { McpCommand } from "./commands/mcp/mcp-command";
import { NewCommand } from "./commands/new/new-command";
import { OpenApiCommand } from "./commands/openapi/openapi-command";
import { RpcTypesCommand } from "./commands/rpc-types/rpc-types-command";
import { VersionCommand } from "./commands/version/version-command";
import { CLI_VERSION } from "./index";

const [, binPath = ""] = process.argv;
const cliProcess = new CliProcess(binPath);

/** The help lists the commands in this order. */
const commandLine = new CommandLine(CLI_VERSION, [
  new NewCommand(),
  new DevCommand(cliProcess),
  new CheckCommand(cliProcess),
  new BuildCommand(),
  new OpenApiCommand(),
  new RpcTypesCommand(),
  new McpCommand(CLI_VERSION, process.stdin, cliProcess),
  new VersionCommand(CLI_VERSION),
]);

commandLine
  .run(process.argv.slice(2), {
    projectRoot: process.cwd(),
    stdout: process.stdout,
    stderr: process.stderr,
  })
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = EXIT_FAILURE;
  });
