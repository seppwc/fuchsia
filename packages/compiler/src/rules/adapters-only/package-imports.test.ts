import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, packageImportsRule } from "../../index";

describe("package imports", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ["access", "src/contexts/ordering/access/owner.ts"],
    ["operations", "src/contexts/ordering/operations/list-orders.op.ts"],
    ["pages", "src/contexts/ordering/pages/orders.page.ts"],
    ["subscribers", "src/contexts/ordering/subscribers/send-receipt.subscriber.ts"],
    ["sagas", "src/contexts/ordering/sagas/fulfil/steps/pay.step.ts"],
    ["events", "src/contexts/ordering/events.ts"],
  ])("are rejected in %s", (layer, path) => {
    const messages = check(path, 'import { Pool } from "pg";\n');

    expect(messages).toEqual([
      `Layer "${layer}" in context "ordering" cannot import the package "pg"; only adapters may.`,
    ]);
  });

  it.each([
    ["a module of Node.js", 'import { readFileSync } from "node:fs";\n', "node:fs"],
    ["only types", 'import type { Pool } from "pg";\n', "pg"],
    ["a dynamic import", 'export const load = () => import("pg");\n', "pg"],
    ["a re-export", 'export { Pool } from "pg";\n', "pg"],
    ["a path to a package", 'export * from "../../../../node_modules/pg";\n', "../../../../node_modules/pg"],
  ])("are rejected in an operation for %s", (_, source, packageName) => {
    const messages = check("src/contexts/ordering/operations/list-orders.op.ts", source);

    expect(messages).toEqual([expect.stringContaining(`cannot import the package "${packageName}"`)]);
  });

  it("are rejected in a site page", () => {
    const messages = check("src/pages/about.page.ts", 'import { Pool } from "pg";\n');

    expect(messages).toEqual([
      'src/pages/ cannot import the package "pg"; only adapters may.',
    ]);
  });

  it.each([
    ["src/pages/components/heading.tsx", "preact"],
    ["src/contexts/ordering/pages/orders.page.ts", "preact/hooks"],
  ])("are allowed in %s for the library of the renderer: %s", (path, packageName) => {
    const messages = check(path, `export * from "${packageName}";\n`, {
      "src/app.ts": 'app({ renderer: { library: "preact", render: String } });\n',
    });

    expect(messages).toEqual([]);
  });

  it.each([
    ["a constant", 'const renderer = { library: "preact" };\napp({ renderer });\n'],
    ["another file", 'import { preactRenderer } from "./renderer";\napp({ renderer: preactRenderer });\n'],
  ])("find the library of a renderer in %s", (_, appSource) => {
    const messages = check("src/pages/about.page.ts", 'import { h } from "preact";\n', {
      "src/app.ts": appSource,
      "src/renderer.ts": 'export const preactRenderer = { library: "preact" };\n',
    });

    expect(messages).toEqual([]);
  });

  it.each([
    ["another package", "src/pages/about.page.ts", "preact-router"],
    ["the library outside pages", "src/contexts/ordering/operations/list-orders.op.ts", "preact"],
  ])("are rejected for %s", (_, path, packageName) => {
    const messages = check(path, `import "${packageName}";\n`, {
      "src/app.ts": 'app({ renderer: { library: "preact" } });\n',
    });

    expect(messages).toEqual([expect.stringContaining(`cannot import the package "${packageName}"`)]);
  });

  it.each([
    ["src/contexts/ordering/adapters/orders.ts", 'import { Pool } from "pg";\n'],
    ["src/contexts/ordering/operations/list-orders.test.ts", 'import { it } from "vitest";\n'],
    ["src/contexts/ordering/operations/list-orders.op.ts", 'import { query } from "fuchsiajs";\n'],
    ["src/contexts/ordering/operations/list-orders.op.ts", 'import "@/ordering/domain/missing.ts";\n'],
    ["src/app.ts", 'import { Pool } from "pg";\n'],
  ])("are allowed in %s: %s", (path, source) => {
    const messages = check(path, source);

    expect(messages).toEqual([]);
  });

  function check(
    path: string,
    source: string,
    otherFiles: Record<string, string> = {},
  ): string[] {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-package-imports-"));
    tempDirs.push(projectDir);
    const tsconfig = JSON.stringify({ include: ["src"] });
    const files = { ...otherFiles, "tsconfig.json": tsconfig, [path]: source };
    for (const [filePath, content] of Object.entries(files)) {
      const target = join(projectDir, filePath);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return checkProject(projectDir, { rules: [packageImportsRule], typeCheck: false }).map(
      ({ message }) => message,
    );
  }
});
