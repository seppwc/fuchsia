import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");

describe("template-and-public rules", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("flags unknown template expressions against page data schema", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/pages/page.html":
        '<h1>{{ orderNumber }} - {{ missingField }}</h1><ul><li for="item in items">{{ item.unknownProp }}</li></ul>',
      "src/contexts/ordering/pages/order.page.ts": `
        import { page, t } from "fuchsiajs";
        export const order = page({
          access: "public",
          input: t.object({ id: t.string() }),
          data: t.object({
            orderNumber: t.string(),
            items: t.array(t.object({ sku: t.string() })),
          }),
          errors: {},
          uses: {},
          template: "./page.html",
          examples: [{ name: "ok", input: { id: "1" }, expect: { contains: "ORD" } }],
          async load({ ok }) {
            return ok({ orderNumber: "ORD-1", items: [{ sku: "A1" }] });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    const templateDiagnostics = diagnostics.filter((d) => d.rule === "template-and-public");
    expect(templateDiagnostics).toHaveLength(2);
    expect(templateDiagnostics[0]!.message).toContain("missingField");
    expect(templateDiagnostics[1]!.message).toContain("item.unknownProp");
  });

  it("allows valid template expressions including for-loop items and if directives", () => {
    const projectDir = createTempProject(tempDirs, {
      "public/styles.css": "body { color: black; }\n",
      "src/contexts/ordering/pages/page.html":
        '<link rel="stylesheet" href="/public/styles.css"><h1 if="showSummary">{{ orderNumber }}</h1><ul><li for="item in items">{{ item.sku }} ({{ item.qty }})</li></ul>',
      "src/contexts/ordering/pages/order.page.ts": `
        import { page, t } from "fuchsiajs";
        export const order = page({
          access: "public",
          input: t.object({ id: t.string() }),
          data: t.object({
            orderNumber: t.string(),
            showSummary: t.boolean(),
            items: t.array(t.object({ sku: t.string(), qty: t.int() })),
          }),
          errors: {},
          uses: {},
          template: "./page.html",
          examples: [{ name: "ok", input: { id: "1" }, expect: { contains: "ORD" } }],
          async load({ ok }) {
            return ok({ orderNumber: "ORD-1", showSummary: true, items: [{ sku: "A1", qty: 2 }] });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    expect(diagnostics.filter((d) => d.rule === "template-and-public")).toEqual([]);
  });

  it("flags missing /public/ files referenced in templates", () => {
    const projectDir = createTempProject(tempDirs, {
      "public/app.js": "console.log('ok');\n",
      "src/contexts/ordering/pages/page.html":
        '<link rel="stylesheet" href="/public/missing.css"><script-like src="/public/app.js?v=1"></script-like><h1>{{ title }}</h1>',
      "src/contexts/ordering/pages/home.page.ts": `
        import { page, t } from "fuchsiajs";
        export const home = page({
          access: "public",
          input: t.object({}),
          data: t.object({ title: t.string() }),
          errors: {},
          uses: {},
          template: "./page.html",
          examples: [{ name: "ok", input: {}, expect: { contains: "Hi" } }],
          async load({ ok }) {
            return ok({ title: "Hi" });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    const publicDiagnostics = diagnostics.filter((d) => d.rule === "template-and-public");
    expect(publicDiagnostics).toHaveLength(1);
    expect(publicDiagnostics[0]!.message).toContain("/public/missing.css");
  });

  it("ignores /public/ in the URLs of other sites", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/pages/page.html":
        '<img src="https://cdn.example.com/public/logo.png"><img src="//cdn.example.com/public/logo.png">',
      "src/contexts/ordering/pages/home.page.ts": `
        import { page, t } from "fuchsiajs";
        export const home = page({
          access: "public",
          input: t.object({}),
          data: t.object({}),
          errors: {},
          uses: {},
          template: "./page.html",
          examples: [{ name: "ok", input: {}, expect: { contains: "img" } }],
          async load({ ok }) {
            return ok({});
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    expect(diagnostics).toEqual([]);
  });

  it.each([
    ["srcset", '<img srcset="/public/small.png 1x, /public/gone.png 2x,/public/large.png 3x">'],
    ["srcset without descriptors", '<img srcset="/public/small.png, /public/gone.png">'],
    ["imagesrcset", '<link imagesrcset="/public/small.png 1x, /public/gone.png 2x">'],
    ["srcset after another site", '<img srcset="//cdn.example/public/a.png 1x, /public/gone.png 2x">'],
    ["style", '<p style="background: url(/public/small.png), url( \'/public/gone.png\' )"></p>'],
    ["style with entities", '<p style="background: url(&quot;/public/small.png&quot;), url(&quot;/public/gone.png&quot;)"></p>'],
    ["style after another site", '<p style="background: url(https://cdn.example/public/a.png), url(/public/gone.png)"></p>'],
  ])("checks each /public/ file on its own (%s)", (_label, template) => {
    const projectDir = createTempProject(tempDirs, {
      "public/small.png": "",
      "public/large.png": "",
      "src/contexts/ordering/pages/page.html": template,
      "src/contexts/ordering/pages/home.page.ts": `
        import { page, t } from "fuchsiajs";
        export const home = page({
          access: "public",
          input: t.object({}),
          data: t.object({}),
          errors: {},
          uses: {},
          template: "./page.html",
          examples: [{ name: "ok", input: {}, expect: { contains: "public" } }],
          async load({ ok }) {
            return ok({});
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    expect(diagnostics.map(({ message }) => message)).toEqual([
      'Template references missing /public/ file "/public/gone.png".',
    ]);
  });

  it("enforces shared template security rules during checkProject", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/pages/page.html":
        '<button onclick="alert(1)">{{ title }}</button>',
      "src/contexts/ordering/pages/unsafe.page.ts": `
        import { page, t } from "fuchsiajs";
        export const unsafe = page({
          access: "public",
          input: t.object({}),
          data: t.object({ title: t.string() }),
          errors: {},
          uses: {},
          template: "./page.html",
          examples: [{ name: "ok", input: {}, expect: { contains: "Hi" } }],
          async load({ ok }) {
            return ok({ title: "Hi" });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    const templateDiagnostics = diagnostics.filter((d) => d.rule === "template-and-public");
    expect(templateDiagnostics).toHaveLength(1);
    expect(templateDiagnostics[0]!.message).toContain("onclick");
  });

  it("flags a template file that does not exist", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/pages/home.page.ts": createHomePage('"./missing.html"'),
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    const templateDiagnostics = diagnostics.filter((d) => d.rule === "template-and-public");
    expect(templateDiagnostics).toHaveLength(1);
    expect(templateDiagnostics[0]!.message).toBe(
      `Template file "${join(projectDir, "src/contexts/ordering/pages/missing.html")}" does not exist.`,
    );
  });

  it("checks templates referenced with new URL(path, import.meta.url)", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/pages/home.html": "<h1>{{ missingField }}</h1>",
      "src/contexts/ordering/pages/home.page.ts": createHomePage(
        'new URL("./home.html", import.meta.url)',
      ),
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    const templateDiagnostics = diagnostics.filter((d) => d.rule === "template-and-public");
    expect(templateDiagnostics).toHaveLength(1);
    expect(templateDiagnostics[0]!.message).toContain("missingField");
  });

  it("enforces thin-run rules on page load", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/pages/page.html":
        "<p>{{ total }}</p>",
      "src/contexts/ordering/pages/orders.page.ts": `
        import { page, t } from "fuchsiajs";
        export const orders = page({
          access: "public",
          input: t.object({ count: t.int() }),
          data: t.object({ total: t.int() }),
          errors: {},
          uses: {},
          template: "./page.html",
          examples: [{ name: "ok", input: { count: 2 }, expect: { contains: "2" } }],
          async load({ input, ok }) {
            let sum = 0;
            for (let i = 0; i < input.count; i++) {
              sum += i;
            }
            return ok({ total: sum });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    const thinDiagnostics = diagnostics.filter((d) => d.rule === "thin-run");
    expect(thinDiagnostics.length).toBeGreaterThanOrEqual(1);
    expect(thinDiagnostics[0]!.message).toContain("Loops are not allowed");
  });

  function createHomePage(template: string): string {
    return `
      import { page, t } from "fuchsiajs";
      export const orders = page({
        access: "public",
        input: t.object({}),
        data: t.object({ title: t.string() }),
        errors: {},
        uses: {},
        template: ${template},
        examples: [{ name: "ok", input: {}, expect: { contains: "Hi" } }],
        load: ({ ok }) => ok({ title: "Hi" }),
      });
    `;
  }

  function createTempProject(
    dirs: string[],
    files: Record<string, string>,
  ): string {
    const dir = mkdtempSync(join(tmpdir(), "fuchsia-compiler-template-public-"));
    dirs.push(dir);

    const tsconfig = {
      compilerOptions: {
        target: "ES2022",
        module: "ESNext",
        moduleResolution: "Bundler",
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        paths: {
          fuchsiajs: [CORE_ENTRY],
        },
      },
      include: ["src/contexts/**/*.ts"],
    };
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(tsconfig, null, 2), "utf8");

    for (const [relativePath, content] of Object.entries(files)) {
      const fullPath = join(dir, relativePath);
      mkdirSync(join(fullPath, ".."), { recursive: true });
      writeFileSync(fullPath, content, "utf8");
    }

    return dir;
  }
});
