import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import {
  EXIT_SUCCESS,
  type CliCommand,
  type CommandContext,
} from "../../command-line/cli-command";
import { parseHeaders, parseOut, parseUrl } from "../../command-line/options";
import { RpcClientGenerator } from "./rpc-client-generator";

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

    const generator = new RpcClientGenerator({
      url,
      headers: parseHeaders(args),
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
