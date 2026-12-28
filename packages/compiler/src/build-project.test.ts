import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildProject } from "./index";

describe("buildProject", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a project without an entry in src/", () => {
    const projectRoot = createProject({ "app.ts": "export {};" });

    expect(() => buildProject({ projectRoot })).toThrow("Could not find src/server.ts or src/app.ts");
  });

  it("compiles modules whose .ts imports run as JavaScript", () => {
    const projectRoot = createProject({
      "src/app.ts": 'import { greet } from "./greet.ts";\nconsole.log(greet("Ada"));',
      "src/greet.ts": "export const greet = (name: string): string => `Hello, ${name}`;",
    });

    const { outDir } = buildProject({ projectRoot });

    const run = spawnSync(process.execPath, [join(outDir, "app.js")], { encoding: "utf8" });
    expect(run.stdout).toBe("Hello, Ada\n");
  });

  it("rebuilds a project that starts from src/server.ts", () => {
    const projectRoot = createProject({ "src/server.ts": "export {};" });
    buildProject({ projectRoot });

    const { outDir, emittedFiles } = buildProject({ projectRoot });

    expect(emittedFiles).toEqual([join(outDir, "server.js")]);
  });

  it("copies templates and public files to matching paths", () => {
    const projectRoot = createProject({
      "src/app.ts": "export {};",
      "src/contexts/site/pages/templates/home.html": "<h1>Home</h1>",
      "public/css/site.css": "body {}",
    });

    const { outDir, copiedTemplates, copiedAssets } = buildProject({ projectRoot });

    expect(copiedTemplates).toEqual([join(outDir, "contexts/site/pages/templates/home.html")]);
    expect(copiedAssets).toEqual([join(outDir, "public/css/site.css")]);
    expect(readFileSync(copiedTemplates[0]!, "utf8")).toBe("<h1>Home</h1>");
  });

  it("leaves out tests and removes files from the previous build", () => {
    const projectRoot = createProject({
      "src/app.ts": "export {};",
      "src/app.test.ts": "export {};",
      "src/removed.ts": "export {};",
    });
    buildProject({ projectRoot });
    rmSync(join(projectRoot, "src/removed.ts"));

    const { outDir, emittedFiles } = buildProject({ projectRoot });

    expect(emittedFiles).toEqual([join(outDir, "app.js")]);
    expect(existsSync(join(outDir, "removed.js"))).toBe(false);
  });

  it("keeps the previous build when a file has a syntax error", () => {
    const projectRoot = createProject({ "src/app.ts": "export {};" });
    const { outDir } = buildProject({ projectRoot });
    writeFileSync(join(projectRoot, "src/app.ts"), "const = 1;", "utf8");

    expect(() => buildProject({ projectRoot })).toThrow(/Could not compile .*app\.ts/);
    expect(existsSync(join(outDir, "app.js"))).toBe(true);
  });

  it.each([
    [".", /must not overlap/],
    ["src/out", /must not overlap/],
    ["public", /must not overlap/],
    ["notes", /is not empty/],
  ])("refuses to replace %s with build output", (outDir, message) => {
    const projectRoot = createProject({
      "src/app.ts": "export {};",
      "notes/todo.txt": "keep me",
    });

    expect(() => buildProject({ projectRoot, outDir })).toThrow(message);
    expect(existsSync(join(projectRoot, "notes/todo.txt"))).toBe(true);
  });

  function createProject(files: Record<string, string>): string {
    const projectRoot = realpathSync(mkdtempSync(join(tmpdir(), "fuchsia-build-project-")));
    tempDirs.push(projectRoot);
    writeFileSync(join(projectRoot, "package.json"), '{ "type": "module" }', "utf8");
    for (const [relativePath, content] of Object.entries(files)) {
      const filePath = join(projectRoot, relativePath);
      mkdirSync(dirname(filePath), { recursive: true });
      writeFileSync(filePath, content, "utf8");
    }
    return projectRoot;
  }
});
