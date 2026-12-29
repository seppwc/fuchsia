import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { assertOneAdapterPerPort } from "../application/ports/adapter-registry";
import type { PortAdapter, PortKind } from "../application/ports/ports";
import { ContextLayout } from "../layout/layout";

type AnyAdapter = PortAdapter<unknown, PortKind>;

function isAdapter(value: unknown): value is AnyAdapter {
  return (
    typeof value === "object" && value !== null && (value as { kind?: unknown }).kind === "adapter"
  );
}

/** What an `.adapter.ts` file exports. It can also have helpers. */
export type AdapterFile = Readonly<Record<string, unknown>>;

/** Adds the adapters in `files` to those in `chosen`, except for ports that already have one. */
export function addFoundAdapters(
  chosen: readonly AnyAdapter[],
  files: readonly AdapterFile[],
): AnyAdapter[] {
  const found = files.flatMap((file) => Object.values(file).filter(isAdapter));
  assertOneAdapterPerPort(found);
  const chosenPorts = new Set(chosen.map(({ port }) => port.token));
  return [...chosen, ...found.filter(({ port }) => !chosenPorts.has(port.token))];
}

async function importAdapterFile(filePath: string): Promise<AdapterFile> {
  const exports = (await import(pathToFileURL(filePath).href)) as AdapterFile;
  if (!Object.values(exports).some(isAdapter)) {
    throw new Error(`"${filePath}" must export at least one adapter().`);
  }
  return exports;
}

/**
 * Imports every adapter that an `adapters/<name>.adapter.ts` file under `contextsDir` exports.
 * An adapter in `chosen` replaces the one that was found for the same port. `serve()` and
 * `createRequestHandler()` do this. Call it for an `OutboxRelay` that you create.
 */
export async function loadAdapters(
  contextsDir: string,
  chosen: readonly AnyAdapter[] = [],
): Promise<AnyAdapter[]> {
  const rootDir = resolve(contextsDir);
  const files: AdapterFile[] = [];
  for (const path of (await readdir(rootDir, { recursive: true })).sort()) {
    if (ContextLayout.isAdapterFile(path)) {
      files.push(await importAdapterFile(join(rootDir, path)));
    }
  }
  return addFoundAdapters(chosen, files);
}
