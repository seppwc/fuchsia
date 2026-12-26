import { relative } from "node:path";
import { runRpcTypesCommand } from "./rpc-types";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import { parseHeaders, parseOut, parseUrl } from "../../command-line/options";

const USAGE =
  'rpc-types --url <schema-url> --out <file> [--header "<name>: <value>"]';

export class RpcTypesCommand implements CliCommand {
  readonly names = ["rpc-types"];
  readonly usage = [USAGE];

  async run(
    args: readonly string[],
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    const url = parseUrl(args);
    const outFile = parseOut(args);
    if (url === undefined || outFile === undefined) {
      throw new Error(`Usage: fuchsia ${USAGE}`);
    }
    const result = await runRpcTypesCommand(projectRoot, {
      url,
      outFile,
      headers: parseHeaders(args),
    });
    stdout.write(
      `Wrote a client for ${result.operationCount} operation(s) -> ${relative(projectRoot, result.outFile)}\n`,
    );
    return EXIT_SUCCESS;
  }
}
