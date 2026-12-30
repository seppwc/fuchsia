import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { EditorDiagnostics } from "./editor-diagnostics";
import { LanguageServer } from "./testing/language-server";

const PLUGIN_ROOT = resolve(__dirname, "..");
const CLOCK_PATH = "src/contexts/ordering/domain/clock.ts";
const READS_CLOCK = "export const now = () => Date.now();\n";
const TEST_TIMEOUT_MS = 20_000;

describe("the TypeScript plugin", () => {
  const projectDirs: string[] = [];
  const servers: LanguageServer[] = [];

  afterEach(() => {
    servers.splice(0).forEach((server) => server.stop());
    for (const dir of projectDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("underlines the code that breaks a rule, and says how to fix it", async () => {
    const { server, clockFile } = openProject({ [CLOCK_PATH]: READS_CLOCK });

    server.open(clockFile, READS_CLOCK);

    expect(await server.findProblems(clockFile)).toMatchObject([
      {
        start: { line: 1, offset: 26 },
        end: { line: 1, offset: 30 },
        text: expect.stringMatching(/\[no-domain-io\]\nFix: Pass the current time/),
        category: "error",
        source: "fuchsia",
      },
    ]);
  }, TEST_TIMEOUT_MS);

  it("follows unsaved changes, and keeps type errors", async () => {
    const { server, clockFile } = openProject({ [CLOCK_PATH]: READS_CLOCK });
    server.open(clockFile, READS_CLOCK);
    await server.findProblems(clockFile);

    server.open(clockFile, 'export const now: number = "noon";\n');

    expect(await server.findProblems(clockFile)).toMatchObject([
      { code: 2322, text: expect.stringContaining("not assignable") },
    ]);
  }, TEST_TIMEOUT_MS);

  it("follows changes of fuchsia.config.json", async () => {
    const { projectDir, server, clockFile } = openProject({ [CLOCK_PATH]: READS_CLOCK });
    server.open(clockFile, READS_CLOCK);

    writeRules(projectDir, '{ "no-domain-io": "warn" }');
    const warnings = await server.findProblems(clockFile);
    rmSync(join(projectDir, "fuchsia.config.json"));
    const errors = await server.findProblems(clockFile);
    writeRules(projectDir, '{ "no-domain-io": "off" }');
    const none = await server.findProblems(clockFile);

    expect(warnings).toMatchObject([{ category: "warning" }]);
    expect(errors).toMatchObject([{ category: "error" }]);
    expect(none).toEqual([]);
  }, TEST_TIMEOUT_MS);

  it("says why the rules cannot run, and keeps type errors", async () => {
    const { projectDir, server, clockFile } = openProject({ [CLOCK_PATH]: READS_CLOCK });
    writeRules(projectDir, '{ "no-such-rule": "off" }');

    server.open(clockFile, 'export const now: number = "noon";\n');

    expect(await server.findProblems(clockFile)).toMatchObject([
      { code: 2322 },
      { category: "warning", text: expect.stringContaining('there is no rule "no-such-rule"') },
    ]);
  }, TEST_TIMEOUT_MS);

  it("asks for another version of TypeScript instead of misreading the code", () => {
    const projectDir = createProject({ [CLOCK_PATH]: READS_CLOCK });
    const clockFile = join(projectDir, CLOCK_PATH);
    const program = ts.createProgram([clockFile], {});
    const editorDiagnostics = new EditorDiagnostics({ ...ts, version: "5.0.4" }, projectDir);

    expect(editorDiagnostics.find(clockFile, program)).toMatchObject([
      {
        category: ts.DiagnosticCategory.Warning,
        messageText: expect.stringContaining("The editor uses TypeScript 5.0.4"),
      },
    ]);
  });

  function openProject(files: Readonly<Record<string, string>>) {
    const projectDir = createProject(files);
    const server = new LanguageServer(projectDir);
    servers.push(server);
    return { projectDir, server, clockFile: join(projectDir, CLOCK_PATH) };
  }

  function createProject(files: Readonly<Record<string, string>>): string {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-plugin-test-"));
    projectDirs.push(projectDir);
    const tsconfig = {
      compilerOptions: { strict: true, types: [], plugins: [{ name: "@fuchsiajs/typescript-plugin" }] },
      include: ["src"],
    };
    const contents = { ...files, "tsconfig.json": JSON.stringify(tsconfig) };
    for (const [path, content] of Object.entries(contents)) {
      mkdirSync(dirname(join(projectDir, path)), { recursive: true });
      writeFileSync(join(projectDir, path), content, "utf8");
    }
    mkdirSync(join(projectDir, "node_modules/@fuchsiajs"), { recursive: true });
    symlinkSync(PLUGIN_ROOT, join(projectDir, "node_modules/@fuchsiajs/typescript-plugin"), "dir");
    return projectDir;
  }

  function writeRules(projectDir: string, rules: string): void {
    writeFileSync(join(projectDir, "fuchsia.config.json"), `{ "rules": ${rules} }`, "utf8");
  }
});
