import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, DEFAULT_CHECK_RULES, definitionLocationRule } from "../index";

describe("definition location", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ["aggregate", "domain/"],
    ["entity", "domain/"],
    ["factory", "domain/"],
    ["strategy", "domain/"],
    ["readPort", "ports/"],
    ["writePort", "ports/"],
    ["repository", "ports/"],
    ["guard", "access/"],
    ["command", "operations/"],
    ["query", "operations/"],
    ["subscriber", "subscribers/"],
    ["saga", "sagas/"],
    ["step", "sagas/"],
    ["adapter", "adapters/"],
  ])("rejects %s() outside contexts, and names %s", (definition, folder) => {
    const messages = check("src/app.ts", `import { app, ${definition} } from "fuchsiajs";\n`);

    expect(messages).toEqual([
      `${definition}() must be used in src/contexts/<context>/${folder}, because the rules for it only apply there.`,
    ]);
  });

  it.each([
    ["command", "src/contexts/ordering/adapters/orders.ts"],
    ["aggregate", "src/contexts/ordering/adapters/orders.ts"],
    ["adapter", "src/contexts/ordering/access/orders.ts"],
    ["command", "src/contexts/ordering/events.ts"],
    ["command", "src/pages/about.page.ts"],
  ])("rejects %s() in %s", (definition, path) => {
    const messages = check(path, `import { ${definition} } from "fuchsiajs";\n`);

    expect(messages).toEqual([expect.stringContaining(`${definition}() must be used in`)]);
  });

  it.each([
    ["page", "src/contexts/<context>/pages/ or src/pages/"],
    ["value", "src/contexts/<context>/domain/ or src/shared/"],
  ])("names both folders for %s()", (definition, folders) => {
    const messages = check("src/app.ts", `import { ${definition} } from "fuchsiajs";\n`);

    expect(messages).toEqual([
      expect.stringContaining(`${definition}() must be used in ${folders}, because`),
    ]);
  });

  it.each([
    ["a file at the root", "main.ts", 'import { command } from "fuchsiajs";\n'],
    ["another name", "src/app.ts", 'import { command as define } from "fuchsiajs";\n'],
    ["a re-export", "src/app.ts", 'export { command } from "fuchsiajs";\n'],
    [
      "a namespace import",
      "src/app.ts",
      'import * as fuchsia from "fuchsiajs";\nfuchsia.command({});\n',
    ],
  ])("rejects a definition through %s", (_, path, source) => {
    const messages = check(path, source);

    expect(messages).toEqual([expect.stringContaining("command() must be used in")]);
  });

  it.each([
    ["an operation", "src/contexts/ordering/operations/a.op.ts", 'import { command } from "fuchsiajs";\n'],
    ["an event in events.ts", "src/contexts/ordering/events.ts", 'import { event } from "fuchsiajs";\n'],
    ["src/pages/", "src/pages/about.page.ts", 'import { page } from "fuchsiajs";\n'],
    ["a test", "src/ordering.test.ts", 'import { command } from "fuchsiajs";\n'],
    ["a type import", "src/app.ts", 'import type { command } from "fuchsiajs";\n'],
    ["app()", "src/app.ts", 'import { app } from "fuchsiajs";\n'],
    ["a function of another package", "src/database.ts", 'import { query } from "database";\n'],
  ])("allows %s", (_, path, source) => {
    expect(check(path, source)).toEqual([]);
  });

  it("is one of the default rules", () => {
    expect(DEFAULT_CHECK_RULES).toContain(definitionLocationRule);
  });

  function check(path: string, source: string): string[] {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-definition-location-"));
    tempDirs.push(projectDir);
    const target = join(projectDir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, source);
    return checkProject(projectDir, {
      rules: [definitionLocationRule],
      typeCheck: false,
    }).map(({ message }) => message);
  }
});
