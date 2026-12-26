#!/usr/bin/env node

import { BuildCommand } from "./cli/build-command";
import { CheckCommand } from "./cli/check-command";
import { EXIT_FAILURE } from "./cli/cli-command";
import { CommandLine } from "./cli/command-line";
import { DevCommand } from "./cli/dev-command";
import { NewCommand } from "./cli/new-command";
import { RpcTypesCommand } from "./cli/rpc-types-command";
import { VersionCommand } from "./cli/version-command";
import { CLI_VERSION } from "./index";

/** The help lists the commands in this order. */
const commandLine = new CommandLine(CLI_VERSION, [
  new NewCommand(),
  new DevCommand(),
  new CheckCommand(),
  new BuildCommand(),
  new RpcTypesCommand(),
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
