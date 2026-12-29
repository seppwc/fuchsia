import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");
const ROLES = 'import { defineRoles } from "fuchsiajs";\nexport const roles = defineRoles("staff");\n';
const CLOCK = "export const now = () => Date.now();\n";
const NOT_CHECKED = "This file is not part of the TypeScript project, so it cannot be checked.";
const NO_CHECK = "@ts-nocheck hides type errors, and the rules need correct types.";

describe("files that could escape the rules", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("checks a file with node_modules in its name", () => {
    const messages = check({ "src/contexts/ordering/domain/node_modules-clock.ts": CLOCK });

    expect(messages).toEqual(["Domain modules must not use Date.now."]);
  });

  it.each([
    "src/contexts/ordering/domain/clock.js",
    "src/contexts/ordering/adapters/clock.mjs",
    "src/shared/clock.js",
    "src/pages/parts/clock.jsx",
    "src/access/roles.js",
  ])("rejects a JavaScript file that TypeScript does not check: %s", (path) => {
    const messages = check({ [path]: CLOCK });

    expect(messages).toEqual([NOT_CHECKED]);
  });

  it("applies the rules to JavaScript files with allowJs", () => {
    const messages = check(
      { "src/contexts/ordering/domain/clock.js": CLOCK },
      { allowJs: true },
    );

    expect(messages).toEqual(["Domain modules must not use Date.now."]);
  });

  it.each(["src/contexts/ordering/domain/order.ts", "src/shared/order.ts", "src/access/roles.ts"])(
    "rejects @ts-nocheck in %s",
    (path) => {
      const messages = check({ [path]: "/* Orders */\n// @ts-nocheck\nexport const total: number = '1';\n" });

      expect(messages).toEqual([NO_CHECK]);
    },
  );

  it.each([
    ["src/generated/client.ts", "// @ts-nocheck\nexport const total: number = '1';\n"],
    ["src/contexts/ordering/domain/order.test.ts", "// @ts-nocheck\nexport const total: number = '1';\n"],
    ["src/contexts/ordering/domain/order.ts", "export const total = 1;\n// @ts-nocheck is not used here.\n"],
    ["src/browser/menu.js", "export const open = () => {};\n"],
  ])("allows what the rules do not limit: %s", (path, source) => {
    const messages = check({ [path]: source });

    expect(messages).toEqual([]);
  });

  it("reports type errors in a project with noCheck", () => {
    const messages = check(
      { "src/shared/total.ts": "export const total: number = '1';\n" },
      { noCheck: true },
    );

    expect(messages).toEqual(["Type 'string' is not assignable to type 'number'."]);
  });

  it.each([
    ["src/contexts/ordering/domain/order.ts", "../../../../../outside/clock"],
    ["src/contexts/ordering/events.ts", "../../../../outside/clock"],
    ["src/shared/clock.ts", "../../../outside/clock"],
    ["src/pages/parts/clock.ts", "../../../../outside/clock"],
  ])("rejects an import from outside the project in %s", (path, specifier) => {
    const messages = check({
      "../outside/clock.ts": CLOCK,
      [path]: `export { now } from "${specifier}";\n`,
    });

    expect(messages).toEqual([
      `"${specifier}" is outside the project, where the rules do not apply; only adapters may import it.`,
    ]);
  });

  it("lets an adapter import from outside the project", () => {
    const messages = check({
      "../outside/clock.ts": CLOCK,
      "src/contexts/ordering/adapters/clock.ts":
        'export { now } from "../../../../../outside/clock";\n',
    });

    expect(messages).toEqual([]);
  });

  it.each([
    ["export const send = fetch;\n", "src/access/roles.ts must not use fetch."],
    ["export const settings = process.env;\n", "src/access/roles.ts must not use process.env."],
    [
      "export const add = (a: number, b: number) => a + b;\n",
      "src/access/roles.ts must not contain functions or classes.",
    ],
    [
      "export class Price {}\n",
      "src/access/roles.ts must not contain functions or classes.",
    ],
  ])("keeps other code out of the roles file: %s", (source, message) => {
    const messages = check({ "src/access/roles.ts": ROLES + source });

    expect(messages).toEqual([message]);
  });

  it("allows role sets, names, and types in the roles file", () => {
    const messages = check({
      "src/access/roles.ts": `
        import { defineRoles } from "fuchsiajs";
        const names = ["customer", "staff"] as const;
        export const roles = defineRoles(...names);
        export const employees = roles.any("staff");
        export type Role = (typeof names)[number];
        export type RoleCheck = (role: Role) => boolean;
      `,
    });

    expect(messages).toEqual([]);
  });

  function check(
    files: Readonly<Record<string, string>>,
    extraOptions: Readonly<Record<string, boolean>> = {},
  ): string[] {
    const workspaceDir = mkdtempSync(join(tmpdir(), "fuchsia-unchecked-files-"));
    tempDirs.push(workspaceDir);
    const projectDir = join(workspaceDir, "app");
    mkdirSync(join(projectDir, "src/contexts"), { recursive: true });
    const compilerOptions = {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      skipLibCheck: true,
      types: [],
      paths: { fuchsiajs: [CORE_ENTRY] },
      ...extraOptions,
    };
    const tsconfig = JSON.stringify({ compilerOptions, include: ["src"] });
    for (const [path, content] of Object.entries({ "tsconfig.json": tsconfig, ...files })) {
      const target = join(projectDir, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return checkProject(projectDir)
      .filter(({ message }) => !message.startsWith("Cannot find name 'process'"))
      .map(({ message }) => message);
  }
});
