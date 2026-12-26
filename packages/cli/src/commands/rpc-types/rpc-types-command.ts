import { relative } from "node:path";
import { runRpcTypesCommand } from "./rpc-types";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import { parseOut } from "../../command-line/options";

const USAGE = "rpc-types --out <file>";

export class RpcTypesCommand implements CliCommand {
  readonly names = ["rpc-types"];
  readonly usage = [USAGE];

  async run(
    args: readonly string[],
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    const outFile = parseOut(args);
    if (outFile === undefined) {
      throw new Error(`Usage: fuchsia ${USAGE}`);
    }
    const result = await runRpcTypesCommand(projectRoot, outFile);
    stdout.write(
      `Wrote the types of ${result.operationCount} operation(s) -> ${relative(projectRoot, result.outFile)}\n`,
    );
    return EXIT_SUCCESS;
  }
}
