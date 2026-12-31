import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");

describe("unique-events", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects two contexts that give an event the same name", () => {
    const problems = check({
      "billing/domain/invoice-events.ts": eventSource('"Cancelled"'),
      "ordering/domain/order-events.ts": eventSource('"Cancelled"'),
    });

    expect(problems).toEqual([
      'unique-events: Another event is named "Cancelled", in src/contexts/billing/domain/invoice-events.ts. Events are delivered by name, so the subscribers of one would run for the other.',
    ]);
  });

  it("finds a name that comes from a constant", () => {
    const problems = check({
      "billing/domain/invoice-events.ts": eventSource('"Cancelled"'),
      "ordering/domain/order-events.ts": `const NAME = "Cancelled";\n${eventSource("NAME")}`,
    });

    expect(problems).toHaveLength(1);
  });

  it.each<[string, Record<string, string>]>([
    ["events with different names", { "ordering/domain/order-events.ts": eventSource('"OrderCancelled"') }],
    [
      "an event that is exported again",
      { "billing/events.ts": 'export { Example } from "./domain/invoice-events.ts";' },
    ],
    ["an event in a test", { "billing/domain/invoice.test.ts": eventSource('"Cancelled"') }],
  ])("allows %s", (_name, files) => {
    const problems = check({
      "billing/domain/invoice-events.ts": eventSource('"Cancelled"'),
      ...files,
    });

    expect(problems).toEqual([]);
  });

  function eventSource(name: string): string {
    return `import { event, t } from "fuchsiajs";\nexport const Example = event(${name}, t.object({}));\n`;
  }

  function check(files: Readonly<Record<string, string>>): string[] {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-unique-events-"));
    tempDirs.push(projectDir);
    const compilerOptions = {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      allowImportingTsExtensions: true,
      noEmit: true,
      strict: true,
      skipLibCheck: true,
      paths: { fuchsiajs: [CORE_ENTRY] },
    };
    const project = {
      "tsconfig.json": JSON.stringify({ compilerOptions, include: ["src"] }),
      ...Object.fromEntries(
        Object.entries(files).map(([path, content]) => [`src/contexts/${path}`, content]),
      ),
    };
    for (const [path, content] of Object.entries(project)) {
      mkdirSync(dirname(join(projectDir, path)), { recursive: true });
      writeFileSync(join(projectDir, path), content);
    }
    return checkProject(projectDir).map(({ rule, message }) => `${rule}: ${message}`);
  }
});
