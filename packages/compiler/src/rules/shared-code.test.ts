import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { ImportAliases } from "fuchsiajs/internal";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");
const SLUGIFY = "export const slugify = (text: string) => text.toLowerCase();\n";

describe("src/shared/", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    "src/contexts/ordering/domain/order-slug.ts",
    "src/contexts/ordering/access/order-slug.ts",
    "src/contexts/ordering/adapters/order-slug.ts",
    "src/contexts/ordering/pages/components/order-slug.ts",
    "src/pages/components/order-slug.ts",
  ])("can be imported by %s", (path) => {
    const messages = check({
      "src/shared/slugify.ts": SLUGIFY,
      [path]: `export { slugify } from "~/shared/slugify";\n`,
    });

    expect(messages).toEqual([]);
  });

  it("can be imported by an operation and a port", () => {
    const messages = check({
      "src/shared/price.ts": `
        import { t } from "fuchsiajs";
        export const PriceSchema = t.object({ cents: t.int() });
        export const double = (cents: number) => cents * 2;
        export type Cents = number;
      `,
      "src/contexts/ordering/ports/prices.ts": `
        import { readPort } from "fuchsiajs";
        import type { Cents } from "~/shared/price";
        export const Prices = readPort<{ find(): Promise<Cents> }>("Prices");
      `,
      "src/contexts/ordering/operations/get-price.op.ts": `
        import { query, t } from "fuchsiajs";
        import { double, PriceSchema } from "~/shared/price";
        export const getPrice = query({
          access: "public",
          schema: {
            input: t.object({}),
            output: PriceSchema,
            errors: {},
          },
          uses: {},
          run: ({ ok }) => ok({ cents: double(5) }),
          examples: [{ name: "has a price", input: {}, expect: { output: { cents: 10 } } }],
        });
      `,
    });

    expect(messages).toEqual([]);
  });

  it("can import its own files", () => {
    const messages = check({
      "src/shared/text/slugify.ts": SLUGIFY,
      "src/shared/links.ts": 'export { slugify } from "./text/slugify";\n',
    });

    expect(messages).toEqual([]);
  });

  it.each([
    ["new Date()", "export const now = () => new Date();\n"],
    ["fetch", 'export const load = () => fetch("https://example.com");\n'],
    ["Math.random", "export const roll = () => Math.random();\n"],
  ])("cannot use %s", (name, source) => {
    const messages = check({ "src/shared/helper.ts": source });

    expect(messages).toEqual([`no-domain-io: Shared modules must not use ${name}.`]);
  });

  it("cannot import a package", () => {
    const messages = check({
      "src/lodash.d.ts": 'declare module "lodash" { export const chunk: unknown; }\n',
      "src/shared/lists.ts": 'export { chunk } from "lodash";\n',
    });

    expect(messages).toEqual(['no-domain-io: Shared modules must not import "lodash".']);
  });

  it.each(["value", "aggregate", "event", "command", "readPort", "defineRoles"])(
    "cannot define something with %s()",
    (name) => {
      const messages = check({
        "src/shared/definition.ts": `import { ${name} } from "fuchsiajs";\nexport const define = ${name};\n`,
      });

      expect(messages).toEqual([
        `no-domain-io: Shared modules must not import "${name}" from "fuchsiajs".`,
      ]);
    },
  );

  it.each([
    ["a file with I/O", "src/database.ts", "../database"],
    ["a context", "src/contexts/ordering/domain/database.ts", "../contexts/ordering/domain/database"],
  ])("cannot give contexts access to %s", (_, path, specifier) => {
    const messages = check({
      [path]: "export const database = {};\n",
      "src/shared/database.ts": `export { database } from "${specifier}";\n`,
    });

    expect(messages).toEqual([
      "context-boundary: src/shared/ may import only its own files from the project.",
    ]);
  });

  it("does not limit its tests", () => {
    const messages = check({ "src/shared/slugify.test.ts": "export const now = new Date();\n" });

    expect(messages).toEqual([]);
  });

  function check(files: Record<string, string>): string[] {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-shared-code-"));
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
    const project = { "src/contexts/ordering/events.ts": "export {};\n", ...files };
    for (const [path, content] of Object.entries({ ...project, "tsconfig.json": tsconfig })) {
      const target = join(projectDir, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return checkProject(projectDir).map(({ rule, message }) => `${rule}: ${message}`);
  }
});
