import {
  SCHEMA_DOCUMENT_VERSION,
  toTypeIr,
  type OperationSchemaEntry,
  type SchemaDocument,
  type TypeIr,
} from "../schema/type-ir";
import type { OperationDefinition } from "./operation";

export function buildSchemaDocument(
  operations: ReadonlyMap<string, OperationDefinition>,
): SchemaDocument {
  const entries: OperationSchemaEntry[] = [];
  const sortedNames = Array.from(operations.keys()).sort((a, b) => a.localeCompare(b));

  for (const rpcName of sortedNames) {
    const operation = operations.get(rpcName)!;
    const dotIndex = rpcName.indexOf(".");
    const context = dotIndex === -1 ? "" : rpcName.slice(0, dotIndex);
    const name = dotIndex === -1 ? rpcName : rpcName.slice(dotIndex + 1);

    const errorEntries = Object.entries(operation.errors);
    let errors: Record<string, TypeIr> | undefined;
    if (errorEntries.length > 0) {
      errors = {};
      for (const [errorName, errorSchema] of errorEntries) {
        errors[errorName] = toTypeIr(errorSchema);
      }
    }

    entries.push({
      context,
      name,
      kind: operation.kind,
      input: toTypeIr(operation.input),
      output: toTypeIr(operation.output),
      ...(errors ? { errors } : {}),
    });
  }

  return {
    version: SCHEMA_DOCUMENT_VERSION,
    operations: entries,
  };
}
