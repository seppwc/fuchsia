import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

export const DEFAULT_OUT_DIR = "dist";

export function isWithin(parentDir: string, candidate: string): boolean {
  const rel = relative(parentDir, candidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** Throws if a build would delete something else than its previous output, which has `entryOutput`. */
export function assertSafeOutDir(
  outDir: string,
  inputDirs: readonly string[],
  entryOutput: string,
): void {
  if (inputDirs.some((inputDir) => isWithin(outDir, inputDir) || isWithin(inputDir, outDir))) {
    throw new Error(`Output directory "${outDir}" must not overlap the project's source files.`);
  }
  if (!existsSync(outDir)) {
    return;
  }
  if (!statSync(outDir).isDirectory()) {
    throw new Error(`Output path "${outDir}" is not a directory.`);
  }
  if (readdirSync(outDir).length > 0 && !existsSync(join(outDir, entryOutput))) {
    throw new Error(
      `Output directory "${outDir}" is not empty and has no ${entryOutput} from a previous build. Empty it or choose another directory.`,
    );
  }
}

export function writeTo(target: string, content: string): string {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content, "utf8");
  return target;
}

export function copyTo(source: string, target: string): string {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  return target;
}
