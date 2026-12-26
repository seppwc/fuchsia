import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { renderRpcTypes } from "./rpc-types-renderer";
import { requestSchemaDocument } from "./schema-request";

export interface RpcTypesCommandOptions {
  /** The schema endpoint of a running app, such as `http://127.0.0.1:3000/schema`. */
  readonly url: string;
  /** Relative to `projectRoot`. */
  readonly outFile: string;
  /** Sent with the request, for a schema that is not public. */
  readonly headers?: Readonly<Record<string, string>>;
}

export interface RpcTypesCommandResult {
  readonly outFile: string;
  readonly operationCount: number;
}

/** Runs `fuchsia rpc-types`. */
export async function runRpcTypesCommand(
  projectRoot: string,
  { url, outFile, headers = {} }: RpcTypesCommandOptions,
): Promise<RpcTypesCommandResult> {
  const schemaDocument = await requestSchemaDocument(url, headers);

  const target = resolve(projectRoot, outFile);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, renderRpcTypes(schemaDocument), "utf8");
  return { outFile: target, operationCount: schemaDocument.operations.length };
}
