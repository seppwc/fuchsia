import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCheckCommand } from "./check";

const CLI_PACKAGE_ROOT = resolve(__dirname, "../../..");
const CORE_PACKAGE_ROOT = resolve(CLI_PACKAGE_ROOT, "../core");
const MINIMAL_APP_FIXTURE = resolve(CLI_PACKAGE_ROOT, "test/fixtures/minimal-app");

describe("fuchsia check page examples", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs a template page's examples alongside an operation of the same name", async () => {
    const projectDir = createProjectWithPage('template: "./home.html"', "Goodbye");

    const result = await runCheckCommand(projectDir);

    expect(result.diagnostics).toEqual([]);
    expect(result.ok).toBe(false);
    expect(result.examples).toMatchObject({ total: 2, passed: 1, failed: 1 });
    expect(result.examples.failures[0]?.operationName).toBe("greeting.sayHello");
  });

  it("reports view pages as skipped, because they need the app's renderer", async () => {
    const projectDir = createProjectWithPage("view: (values) => values.title", "Goodbye");

    const result = await runCheckCommand(projectDir);

    expect(result.diagnostics).toEqual([]);
    expect(result.examples).toMatchObject({ ok: true, total: 1 });
    expect(result.skippedPages).toEqual(["greeting.sayHello"]);
  });

  function createProjectWithPage(renderOption: string, expectedText: string): string {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-check-test-"));
    tempDirs.push(projectDir);
    cpSync(MINIMAL_APP_FIXTURE, projectDir, { recursive: true });
    rmSync(join(projectDir, "src/app.ts"));
    mkdirSync(join(projectDir, "node_modules"), { recursive: true });
    symlinkSync(CORE_PACKAGE_ROOT, join(projectDir, "node_modules/fuchsiajs"), "dir");

    const pagesDir = join(projectDir, "src/contexts/greeting/pages");
    mkdirSync(pagesDir);
    writeFileSync(join(pagesDir, "home.html"), "<h1>{{ title }}</h1>", "utf8");
    writeFileSync(
      join(pagesDir, "say-hello.page.ts"),
      `import { page, t } from "fuchsiajs";
export const sayHello = page({
  access: "public",
  input: t.object({}),
  data: t.object({ title: t.string() }),
  errors: {},
  uses: {},
  load: ({ ok }) => ok({ title: "Hello" }),
  ${renderOption},
  examples: [{ name: "shows title", input: {}, expect: { contains: "${expectedText}" } }],
});`,
      "utf8",
    );
    return projectDir;
  }
});
