import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

/** The module that makes Node.js understand `@/` and `~/` when it is imported. */
export function findAliasesModule(): string {
  return pathToFileURL(createRequire(import.meta.url).resolve("@fuchsiajs/cli/aliases")).href;
}

/** Lets this process import project files that use `@/` and `~/`. */
export async function enableAliases(): Promise<void> {
  await import(findAliasesModule());
}
