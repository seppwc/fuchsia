import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject } from "./index";

const NODE_TYPES = resolve(__dirname, "../../../node_modules/@types/node");

describe("a project without a tsconfig.json", () => {
  const projectDirs: string[] = [];

  afterEach(() => {
    for (const dir of projectDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("can use the types that are installed", () => {
    const projectDir = createProject("export const port = process.env.PORT;\n");

    const diagnostics = checkProject(projectDir, { rules: [] });

    expect(diagnostics.map(({ message }) => message)).toEqual([]);
  });

  function createProject(source: string): string {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-program-test-"));
    projectDirs.push(projectDir);
    mkdirSync(join(projectDir, "node_modules/@types"), { recursive: true });
    symlinkSync(NODE_TYPES, join(projectDir, "node_modules/@types/node"), "dir");
    writeFileSync(join(projectDir, "port.ts"), source, "utf8");
    return projectDir;
  }
});
