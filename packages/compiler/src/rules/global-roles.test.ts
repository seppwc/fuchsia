import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { ImportAliases } from "fuchsiajs/internal";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");
const ROLES = 'import { defineRoles } from "fuchsiajs";\nexport const roles = defineRoles("staff");\n';
const IMPORT_ROLES = 'export { roles } from "~/access/roles";\n';

describe("global roles", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(["access", "adapters"])("lets %s/ of a context import the roles", (layer) => {
    const messages = check({
      "src/access/roles.ts": ROLES,
      [`src/contexts/ordering/${layer}/staff.ts`]: IMPORT_ROLES,
    });

    expect(messages).toEqual([]);
  });

  it("lets an operation import the roles", () => {
    const messages = check({
      "src/access/roles.ts": ROLES,
      "src/contexts/ordering/operations/count-orders.op.ts": `
        import { query, t } from "fuchsiajs";
        import { roles } from "~/access/roles";
        export const countOrders = query({
          access: roles.any("staff"),
          schema: {
            input: t.object({}),
            output: t.object({}),
            errors: {},
          },
          uses: {},
          run: ({ ok }) => ok({}),
          examples: [
            { name: "counts", actor: { id: "1", role: "staff" }, input: {}, expect: { output: {} } },
          ],
        });
      `,
    });

    expect(messages).toEqual([]);
  });

  it.each(["domain", "ports"])("does not let %s/ import the roles", (layer) => {
    const messages = check({
      "src/access/roles.ts": ROLES,
      [`src/contexts/ordering/${layer}/staff.ts`]:
        'import type { roles } from "~/access/roles";\nexport type Roles = typeof roles;\n',
    });

    expect(messages).toEqual([
      `context-boundary: Layer "${layer}" in context "ordering" cannot import roles.`,
    ]);
  });

  it("rejects other files of src/access/ in a context", () => {
    const messages = check({
      "src/access/authenticate.ts": "export const roles = {};\n",
      "src/contexts/ordering/access/staff.ts":
        'export { roles } from "~/access/authenticate";\n',
    });

    expect(messages).toEqual([expect.stringContaining("outside the context layout")]);
  });

  it.each([
    ["defineRoles", ROLES],
    [
      "defineRoles under another name",
      'import { defineRoles as define } from "fuchsiajs";\nexport const roles = define("staff");\n',
    ],
  ])("rejects %s in a context or a site page", (_, source) => {
    const messages = check({
      "src/contexts/ordering/access/roles.ts": source,
      "src/pages/shared/roles.ts": source,
    });

    expect(messages).toEqual([
      expect.stringContaining("global-roles: Roles must be defined in src/access/roles.ts"),
      expect.stringContaining("global-roles: Roles must be defined in src/access/roles.ts"),
    ]);
  });

  it("keeps the roles file from giving contexts access to other files", () => {
    const messages = check({
      "src/database.ts": "export const database = {};\n",
      "src/access/roles.ts": `${ROLES}export { database } from "../database";\n`,
      "src/contexts/ordering/events.ts": "export {};\n",
    });

    expect(messages).toEqual(['global-roles: src/access/roles.ts may import only "fuchsiajs".']);
  });

  function check(files: Record<string, string>): string[] {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-global-roles-"));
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
    for (const [path, content] of Object.entries({ ...files, "tsconfig.json": tsconfig })) {
      const target = join(projectDir, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return checkProject(projectDir).map(({ rule, message }) => `${rule}: ${message}`);
  }
});
