import { readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { IGNORED_DIRS, TEST_FILE } from "../program";

export const TYPESCRIPT_FILE = /\.([cm]?)tsx?$/;
export const JAVASCRIPT_FILE = /\.[cm]?js$/;
const DECLARATION_FILE = /\.d\.[cm]?ts$/;

export function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      return IGNORED_DIRS.has(entry.name) ? [] : listFiles(fullPath);
    }
    return entry.isFile() ? [fullPath] : [];
  });
}

/** Everything in a directory that belongs in a build, which leaves out tests. */
export function listSourceFiles(dir: string): string[] {
  return listFiles(dir).filter(
    (file) => !DECLARATION_FILE.test(file) && !TEST_FILE.test(basename(file)),
  );
}
