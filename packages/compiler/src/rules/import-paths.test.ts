import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, importPathsRule } from "../index";

const ALIASES = { "@/*": ["./src/contexts/*"], "~/*": ["./src/*"] };

describe("import paths", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ["src/contexts/ordering/domain/order.ts", "./line.ts"],
    ["src/contexts/ordering/operations/place-order.op.ts", "../domain/line.ts"],
    ["src/contexts/ordering/operations/place-order.op.ts", "@/ordering/domain/line.ts"],
    ["src/contexts/billing/subscribers/bill.subscriber.ts", "@/ordering/events.ts"],
    ["src/contexts/billing/subscribers/bill.subscriber.ts", "@/ordering"],
    ["src/contexts/ordering/adapters/orders.ts", "~/database.ts"],
    ["src/contexts/ordering/domain/order.test.ts", "../../../database.ts"],
    ["src/pages/index.page.ts", "../database.ts"],
    ["src/app.ts", "./contexts/ordering/events.ts"],
    ["src/tools/release/version.ts", "../../../package.json"],
    ["src/app.ts", "@scope/package"],
  ])("lets %s import %s", (file, specifier) => {
    expect(check({ [file]: `import "${specifier}";` })).toEqual([]);
  });

  it.each([
    ["src/contexts/ordering/sagas/ship/ship.saga.ts", "../../events.ts", "@/ordering/events.ts"],
    ["src/contexts/ordering/adapters/orders.ts", "../../../database.ts", "~/database.ts"],
    ["src/contexts/ordering/adapters/orders.ts", "./../../../database.ts", "~/database.ts"],
    ["src/pages/parts/header.ts", "../../database.ts", "~/database.ts"],
  ])("rejects more than one step up: %s imports %s", (file, specifier, alias) => {
    expect(check({ [file]: `import "${specifier}";` })).toEqual([
      `"${specifier}" goes up more than one folder. Import "${alias}" instead.`,
    ]);
  });

  it("rejects one step up that leaves the context", () => {
    const problems = check({
      "src/contexts/billing/events.ts": 'export * from "../ordering/events.ts";',
    });

    expect(problems).toEqual([
      '"../ordering/events.ts" leaves the context "billing" with a relative path. Import "@/ordering/events.ts" instead.',
    ]);
  });

  it.each([
    ["~/contexts/ordering/events.ts", "@/ordering/events.ts", "must use the alias"],
    ["@/ordering/index.ts", "@/ordering", "must name only the context"],
    ["@/ordering/index", "@/ordering", "must name only the context"],
    ["@/ordering/", "@/ordering", "must name only the context"],
    ["~/contexts/ordering/index.ts", "@/ordering", "must use the alias"],
    ["@/ordering/../../database.ts", "~/database.ts", 'must not contain "." or ".."'],
    ["src/database.ts", "~/database.ts", "uses neither a relative path nor"],
  ])("rejects %s, and suggests %s", (specifier, alias, reason) => {
    const problems = check({ "src/app.ts": `import "${specifier}";` });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(reason);
    expect(problems[0]).toContain(`Import "${alias}" instead.`);
  });

  it.each([
    'export { database } from "../../../database.ts";',
    'export const load = () => import("../../../database.ts");',
    'export type Database = import("../../../database.ts").Database;',
  ])("covers %s", (source) => {
    expect(check({ "src/contexts/ordering/adapters/orders.ts": source })).toHaveLength(1);
  });

  it.each<Record<string, string[]>>([{}, { "@/*": ["./src/*"], "~/*": ["./src/*"] }])(
    "asks for the paths that tsconfig.json needs instead of %j",
    (paths) => {
      const problems = check({ "src/app.ts": 'import "@/ordering/events.ts";' }, paths);

      expect(problems).toEqual([
        'tsconfig.json does not resolve "@/ordering/events.ts" to a file in src/. Set "paths": {"@/*":["./src/contexts/*"],"~/*":["./src/*"]} in the compilerOptions of tsconfig.json.',
      ]);
    },
  );

  it("resolves the aliases in a project without tsconfig.json", () => {
    expect(check({ "src/app.ts": 'import "@/ordering/events.ts";' }, null)).toEqual([]);
  });

  function check(
    files: Record<string, string>,
    paths: Record<string, string[]> | null = ALIASES,
  ): string[] {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-import-paths-"));
    tempDirs.push(projectDir);
    const compilerOptions = {
      module: "ESNext",
      moduleResolution: "Bundler",
      allowImportingTsExtensions: true,
      noEmit: true,
      baseUrl: ".",
      paths,
    };
    const projectFiles = {
      "src/database.ts": "export interface Database {}\nexport const database = {};",
      "src/contexts/ordering/events.ts": "export {};",
      "src/contexts/ordering/index.ts": "export {};",
      "src/contexts/ordering/domain/line.ts": "export {};",
      ...(paths && { "tsconfig.json": JSON.stringify({ compilerOptions, include: ["src"] }) }),
      ...files,
    };
    for (const [path, content] of Object.entries(projectFiles)) {
      mkdirSync(dirname(join(projectDir, path)), { recursive: true });
      writeFileSync(join(projectDir, path), content);
    }
    return checkProject(projectDir, { rules: [importPathsRule], typeCheck: false }).map(
      ({ message, fix }) => `${message} ${fix}`,
    );
  }
});
