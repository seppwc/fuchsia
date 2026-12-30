import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, domainLoopsRule } from "../index";

describe("domain-loops", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("warns until 1.0.0 about two folders that import each other", () => {
    const projectDir = createProject({
      "ordering/domain/orders/order.ts": 'import "../pricing/discount.ts";',
      "ordering/domain/pricing/discount.ts": 'import "../orders/order.ts";',
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics.map(({ rule, failsFrom }) => `${rule} ${failsFrom}`)).toEqual([
      "domain-loops 1.0.0",
      "domain-loops 1.0.0",
    ]);
    expect(diagnostics.map(({ message }) => message).sort()).toEqual([
      'Folders in domain/ of "ordering" import each other in a loop: orders → pricing → orders.',
      'Folders in domain/ of "ordering" import each other in a loop: pricing → orders → pricing.',
    ]);
  });

  it("finds a loop through a third folder", () => {
    const loops = check({
      "ordering/domain/cart/cart.ts": 'import "../orders/order.ts";',
      "ordering/domain/orders/order.ts": 'import "../pricing/discount.ts";',
      "ordering/domain/pricing/discount.ts": 'import "../cart/cart.ts";',
    });

    expect(loops).toEqual([
      "ordering/domain/cart/cart.ts: cart → orders → pricing → cart",
      "ordering/domain/orders/order.ts: orders → pricing → cart → orders",
      "ordering/domain/pricing/discount.ts: pricing → cart → orders → pricing",
    ]);
  });

  it.each([
    ["a type", 'import type { Order } from "../orders/order.ts";'],
    ["a re-export", 'export * from "../orders/order.ts";'],
    ["an alias", 'import "@/ordering/domain/orders/order.ts";'],
    ["a deeper folder", 'import "../orders/lines/line.ts";'],
  ])("counts the import of %s", (_name, source) => {
    const loops = check({
      "ordering/domain/orders/order.ts": 'import "../pricing/discount.ts";\nexport type Order = 1;',
      "ordering/domain/orders/lines/line.ts": "export {};",
      "ordering/domain/pricing/discount.ts": source,
    });

    expect(loops).toHaveLength(2);
  });

  it("reports each folder once, however many files import the other", () => {
    const loops = check({
      "ordering/domain/orders/order.ts": 'import "../pricing/discount.ts";',
      "ordering/domain/orders/order-line.ts": 'import "../pricing/discount.ts";',
      "ordering/domain/pricing/discount.ts": 'import "../orders/order.ts";',
    });

    expect(loops).toHaveLength(2);
  });

  it.each<[string, Record<string, string>]>([
    [
      "folders that depend on each other in one direction",
      {
        "ordering/domain/cart/cart.ts": 'import "../pricing/discount.ts";',
        "ordering/domain/orders/order.ts": 'import "../cart/cart.ts";\nimport "../pricing/discount.ts";',
        "ordering/domain/pricing/discount.ts": "export {};",
      },
    ],
    [
      "files of one folder that import each other",
      {
        "ordering/domain/orders/order.ts": 'import "./line.ts";',
        "ordering/domain/orders/line.ts": 'import "./order.ts";',
      },
    ],
    [
      "files directly in domain/",
      {
        "ordering/domain/order.ts": 'import "./pricing/discount.ts";',
        "ordering/domain/pricing/discount.ts": 'import "../order.ts";',
      },
    ],
    [
      "folders with the same names in different contexts",
      {
        "billing/domain/orders/order.ts": 'import "../pricing/discount.ts";',
        "billing/domain/pricing/discount.ts": "export {};",
        "ordering/domain/orders/order.ts": "export {};",
        "ordering/domain/pricing/discount.ts": 'import "../orders/order.ts";',
      },
    ],
    [
      "tests",
      {
        "ordering/domain/orders/order.ts": 'import "../pricing/discount.ts";',
        "ordering/domain/pricing/discount.ts": "export {};",
        "ordering/domain/pricing/discount.test.ts": 'import "../orders/order.ts";',
      },
    ],
  ])("allows %s", (_name, files) => {
    expect(check(files)).toEqual([]);
  });

  /** Returns each loop, sorted, as `<file>: <folder> → <folder>`, with the file relative to `src/contexts/`. */
  function check(files: Readonly<Record<string, string>>): string[] {
    const projectDir = createProject(files);
    return checkProject(projectDir, { rules: [domainLoopsRule], typeCheck: false })
      .map(({ file, message }) => {
        const path = message.slice(message.indexOf("loop: ") + "loop: ".length, -1);
        return `${relative(join(projectDir, "src/contexts"), file)}: ${path}`;
      })
      .sort();
  }

  function createProject(files: Readonly<Record<string, string>>): string {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-domain-loops-"));
    tempDirs.push(projectDir);
    const compilerOptions = {
      module: "ESNext",
      moduleResolution: "Bundler",
      allowImportingTsExtensions: true,
      moduleDetection: "force",
      noEmit: true,
      types: [],
      paths: { "@/*": ["./src/contexts/*"], "~/*": ["./src/*"] },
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
    return projectDir;
  }
});
