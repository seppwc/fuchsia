import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CommandArguments } from "../../command-line/command-arguments";
import type { CliProcess } from "../../command-line/cli-process";
import { McpServer } from "./mcp-server";
import { createMcpTools } from "./mcp-tools";

/** Serves the project to a coding agent, with one JSON message per line. */
export class McpCommand implements CliCommand {
  readonly names = ["mcp"];
  readonly usage = ["mcp"];
  readonly options = [];

  constructor(
    private readonly version: string,
    private readonly stdin: Readable,
    private readonly cliProcess: CliProcess,
  ) {}

  /** Runs until the agent closes standard input. */
  async run(
    _args: CommandArguments,
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    const server = new McpServer(
      this.version,
      createMcpTools(projectRoot, this.cliProcess),
    );
    for await (const line of createInterface({ input: this.stdin })) {
      if (line.trim() === "") {
        continue;
      }
      const response = await server.handle(line);
      if (response) {
        stdout.write(`${JSON.stringify(response)}\n`);
      }
    }
    return EXIT_SUCCESS;
  }
}
