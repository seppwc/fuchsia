import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import type { CommandArguments } from "../../command-line/command-arguments";
import { RpcClientGenerator } from "./rpc-client-generator";

const USAGE =
  'rpc-types --url <openapi-url> --out <file> [--header "<name>: <value>"]';

export class RpcTypesCommand implements CliCommand {
  readonly names = ["rpc-types"];
  readonly usage = [USAGE];
  readonly options = ["--url", "--out", "--header"];

  async run(
    args: CommandArguments,
    { projectRoot, stdout }: CommandContext,
  ): Promise<number> {
    const url = args.url("--url");
    const outFile = args.path("--out");
    if (url === undefined || outFile === undefined) {
      throw new Error(`Usage: fuchsia ${USAGE}`);
    }

    const generator = new RpcClientGenerator({
      url,
      headers: args.headers("--header"),
    });
    const { source, operationCount } = await generator.generate();
    const outPath = resolve(projectRoot, outFile);
    this.writeFile(outPath, source);
    stdout.write(
      `Wrote a client for ${operationCount} operation(s) -> ${relative(projectRoot, outPath)}\n`,
    );
    return EXIT_SUCCESS;
  }

  private writeFile(path: string, content: string): void {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, "utf8");
  }
}
