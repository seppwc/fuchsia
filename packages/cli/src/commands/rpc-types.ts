import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { buildSchemaDocument, loadContexts } from "fuchsiajs";
import { renderRpcTypes } from "./rpc-types-renderer";

export interface RpcTypesCommandResult {
  readonly outFile: string;
  readonly operationCount: number;
}

/** Runs `fuchsia rpc-types`. `outFile` is relative to `projectRoot`. */
export async function runRpcTypesCommand(
  projectRoot: string,
  outFile: string,
): Promise<RpcTypesCommandResult> {
  const root = resolve(projectRoot);
  const { operations } = await loadContexts(join(root, "src/contexts"));
  const schemaDocument = buildSchemaDocument(operations);

  const target = resolve(root, outFile);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, renderRpcTypes(schemaDocument), "utf8");
  return { outFile: target, operationCount: schemaDocument.operations.length };
}
