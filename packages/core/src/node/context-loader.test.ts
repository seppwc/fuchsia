import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadContexts } from "./context-loader";

const CORE_ENTRY = resolve(__dirname, "../index.ts");

const STUB_OPERATION_SOURCE = (kind: "command" | "query") => `{
  kind: "${kind}",
  access: "public",
  input: { parse: (v) => ({ ok: true, value: v }), toIr: () => ({ kind: "object", fields: {} }) },
  output: { parse: (v) => ({ ok: true, value: v }), toIr: () => ({ kind: "object", fields: {} }) },
  errors: {},
  uses: {},
  run: () => ({ ok: true, value: { id: "ord_1" } }),
  examples: [],
}`;

describe("loadContexts", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });

  it("loads default-exported operations from context directories using ContextLayout naming", async () => {
    const root = await createTempDir();
    const opsDir = join(root, "order-management", "operations");
    await mkdir(opsDir, { recursive: true });
    await writeFile(
      join(opsDir, "place-order.op.mjs"),
      `export default ${STUB_OPERATION_SOURCE("command")};`,
      "utf8",
    );
    await writeFile(join(opsDir, "notes.txt"), "ignore me", "utf8");

    const loaded = await loadContexts(root);

    expect(Object.keys(loaded.operations)).toEqual(["orderManagement.placeOrder"]);
    expect(loaded.operations["orderManagement.placeOrder"]?.kind).toBe("command");
  });

  it("rejects a named export, because definitions are default exports", async () => {
    const root = await createTempDir();
    const opsDir = join(root, "billing", "operations");
    await mkdir(opsDir, { recursive: true });
    await writeFile(
      join(opsDir, "get-invoice.op.mjs"),
      `export const getInvoice = ${STUB_OPERATION_SOURCE("query")};`,
      "utf8",
    );

    await expect(loadContexts(root)).rejects.toThrow(
      /must default-export a command\(\) or query\(\)/,
    );
  });

  it.each([
    ["ordering/operations/placeOrder.op.mjs", /Only "operations\/<name>\.op\.ts" files/],
    ["ordering/operations/place-order.mjs", /Only "operations\/<name>\.op\.ts" files/],
    ["ordering/services/pricing.mjs", /Unknown folder "services"/],
  ])("rejects %s instead of skipping it", async (path, message) => {
    const root = await createTempDir();
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), "export {};", "utf8");

    await expect(loadContexts(root)).rejects.toThrow(message);
  });

  it("skips non-directory entries and context folders without an operations directory", async () => {
    const root = await createTempDir();
    await writeFile(join(root, "README.md"), "# contexts", "utf8");
    await mkdir(join(root, "empty-context", "domain"), { recursive: true });

    const loaded = await loadContexts(root);

    expect(loaded.operations).toEqual({});
  });

  it("throws when contexts directory does not exist", async () => {
    await expect(loadContexts("/nonexistent-fuchsia-contexts-dir")).rejects.toThrow(
      /does not exist/,
    );
  });

  it("throws when an operation file does not export an operation definition", async () => {
    const root = await createTempDir();
    const opsDir = join(root, "billing", "operations");
    await mkdir(opsDir, { recursive: true });
    await writeFile(join(opsDir, "charge-card.op.mjs"), `export const notAnOp = 42;`, "utf8");

    await expect(loadContexts(root)).rejects.toThrow(/must default-export a command\(\) or query\(\)/);
  });

  it("loads policies from context policies directories", async () => {
    const root = await createTempDir();
    const policiesDir = join(root, "inventory", "policies");
    await mkdir(policiesDir, { recursive: true });
    await writeFile(
      join(policiesDir, "reserve-stock.policy.mjs"),
      `export default {
  kind: "policy",
  on: { name: "OrderPlaced", create: (p) => ({ type: "OrderPlaced", payload: p }), parse: (v) => ({ ok: true, value: v }) },
  uses: {},
  run: () => {},
};`,
      "utf8",
    );
    await writeFile(
      join(policiesDir, "notify-warehouse.policy.mjs"),
      `export default {
  kind: "policy",
  on: { name: "OrderPlaced", create: (p) => ({ type: "OrderPlaced", payload: p }), parse: (v) => ({ ok: true, value: v }) },
  uses: {},
  run: () => {},
};`,
      "utf8",
    );

    const loaded = await loadContexts(root);

    expect(loaded.policies).toHaveLength(2);
    expect(loaded.policies.map((p) => p.on.name)).toEqual(["OrderPlaced", "OrderPlaced"]);
  });

  it("resolves a page() template path relative to the page file", async () => {
    const root = await createTempDir();
    const pagesDir = join(root, "order-management", "pages");
    await writePageFile(pagesDir, "order-list.page.ts", 'template: "./templates/list.html"');
    await mkdir(join(pagesDir, "templates"));
    await writeFile(join(pagesDir, "templates", "list.html"), "<h1>Orders</h1>", "utf8");

    const loaded = await loadContexts(root);

    expect(loaded.pages["orderManagement.orderList"]?.template).toBe(
      join(pagesDir, "templates", "list.html"),
    );
  });

  it("loads view pages without using an .html file of the same name", async () => {
    const root = await createTempDir();
    const pagesDir = join(root, "order-management", "pages");
    await writePageFile(pagesDir, "order-list.page.ts", "view: (values) => values");
    await writeFile(join(pagesDir, "order-list.html"), "<h1>Orders</h1>", "utf8");

    const loaded = await loadContexts(root);

    expect(loaded.pages["orderManagement.orderList"]?.template).toBeUndefined();
  });

  it("throws when a page references a template file that does not exist", async () => {
    const root = await createTempDir();
    const pagesDir = join(root, "ordering", "pages");
    await writePageFile(pagesDir, "order-list.page.ts", 'template: "./missing.html"');

    await expect(loadContexts(root)).rejects.toThrow(
      `references template file "${join(pagesDir, "missing.html")}", which does not exist`,
    );
  });

  async function writePageFile(
    pagesDir: string,
    fileName: string,
    renderOption: string,
  ): Promise<void> {
    await mkdir(pagesDir, { recursive: true });
    await writeFile(
      join(pagesDir, fileName),
      `import { page, t } from ${JSON.stringify(CORE_ENTRY)};
export default page({
  access: "public",
  input: t.object({}),
  data: t.object({}),
  errors: {},
  uses: {},
  ${renderOption},
  load: ({ ok }) => ok({}),
  examples: [{ name: "renders", input: {}, expect: { contains: "Orders" } }],
});`,
      "utf8",
    );
  }

  async function createTempDir(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "fuchsia-ctx-"));
    tempDirs.push(dir);
    return dir;
  }
});
