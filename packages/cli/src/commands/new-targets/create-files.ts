import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative } from "node:path";

export interface ScaffoldResult {
  readonly createdFiles: readonly string[];
}

export interface NewFile {
  readonly path: string;
  readonly content: string;
}

/** Writes all files, or none if one of them exists. */
export function createFiles(
  projectRoot: string,
  files: readonly NewFile[],
): ScaffoldResult {
  for (const { path } of files) {
    if (existsSync(path)) {
      throw new Error(`File "${relative(projectRoot, path)}" already exists.`);
    }
  }
  for (const { path, content } of files) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, "utf8");
  }
  return { createdFiles: files.map(({ path }) => relative(projectRoot, path)) };
}
