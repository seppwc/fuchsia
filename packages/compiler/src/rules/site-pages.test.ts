import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { ImportAliases } from "fuchsiajs/internal";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");
const ABOUT_CONFIG = `{
  access: "public",
  input: t.object({}),
  data: t.object({}),
  errors: {},
  uses: {},
  load: ({ ok }) => ok({}),
  view: () => "",
  examples: [{ name: "loads", input: {}, expect: { data: {} } }],
}`;
const ABOUT = `import { page, t } from "fuchsiajs";\nexport const about = page(${ABOUT_CONFIG});\n`;

describe("site pages", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lets a page import the roles and its own components", () => {
    const messages = check({
      "src/access/roles.ts":
        'import { defineRoles } from "fuchsiajs";\nexport const roles = defineRoles("staff");\n',
      "src/pages/components/header.ts": "export const header = 1;\n",
      "src/pages/about.page.ts": `import "../access/roles";\nimport "./components/header";\n${ABOUT}`,
    });

    expect(messages).toEqual([]);
  });

  it.each(["../contexts/ordering/domain/price", "../contexts/ordering/events", "../database"])(
    "does not let a page import %s",
    (specifier) => {
      const messages = check({
        "src/database.ts": "export {};\n",
        "src/contexts/ordering/domain/price.ts": "export {};\n",
        "src/pages/about.page.ts": `import "${specifier}";\n${ABOUT}`,
      });

      expect(messages).toEqual([
        "context-boundary: src/pages/ may import only src/access/roles.ts, src/shared/, and its own files from the project.",
      ]);
    },
  );

  it.each(["adapters", "access"])("does not let %s/ of a context import a page", (layer) => {
    const messages = check({
      "src/pages/components/header.ts": "export const header = 1;\n",
      [`src/contexts/ordering/${layer}/header.ts`]:
        'export { header } from "~/pages/components/header";\n',
    });

    expect(messages).toEqual([
      expect.stringContaining('Context "ordering" cannot import from src/pages/'),
    ]);
  });

  it.each([
    ["src/pages/about.ts", "export {};\n", 'Only "<name>.page.ts"'],
    ["src/pages/rpc.page.ts", "export {};\n", '"/rpc" belongs to the framework'],
    ["src/pages/contact.page.ts", ABOUT, 'must export only "contact"'],
    [
      "src/pages/about.page.ts",
      `import { page, t } from "fuchsiajs";\nconst config = ${ABOUT_CONFIG.replace("({ ok }) => ok({})", "() => { throw new Error(); }")};\nexport const about = page(config as never);\n`,
      "must receive an object literal",
    ],
  ])("rejects %s when it does not fit the layout", (path, source, reason) => {
    const messages = check({ [path]: source });

    expect(messages).toContainEqual(expect.stringMatching(/^context-layout: /));
    expect(messages.join("\n")).toContain(reason);
  });

  function check(files: Record<string, string>): string[] {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-site-pages-"));
    tempDirs.push(projectDir);
    const tsconfig = JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        paths: { ...ImportAliases.tsconfigPaths, fuchsiajs: [CORE_ENTRY] },
      },
      include: ["src"],
    });
    const projectFiles = {
      "src/contexts/ordering/events.ts": "export {};\n",
      ...files,
      "tsconfig.json": tsconfig,
    };
    for (const [path, content] of Object.entries(projectFiles)) {
      const target = join(projectDir, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return checkProject(projectDir).map(({ rule, message }) => `${rule}: ${message}`);
  }
});
