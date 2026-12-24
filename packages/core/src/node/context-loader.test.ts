import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadContexts } from "./context-loader";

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

    expect(Array.from(loaded.operations.keys())).toEqual(["orderManagement.placeOrder"]);
    expect(loaded.operations.get("orderManagement.placeOrder")?.kind).toBe("command");
  });

  it("loads a single named-exported operation when no default export exists", async () => {
    const root = await createTempDir();
    const opsDir = join(root, "billing", "operations");
    await mkdir(opsDir, { recursive: true });
    await writeFile(
      join(opsDir, "get-invoice.op.mjs"),
      `export const getInvoice = ${STUB_OPERATION_SOURCE("query")};`,
      "utf8",
    );

    const loaded = await loadContexts(root);

    expect(Array.from(loaded.operations.keys())).toEqual(["billing.getInvoice"]);
    expect(loaded.operations.get("billing.getInvoice")?.kind).toBe("query");
  });

  it("throws when an operation file exports multiple operations without a default export", async () => {
    const root = await createTempDir();
    const opsDir = join(root, "billing", "operations");
    await mkdir(opsDir, { recursive: true });
    await writeFile(
      join(opsDir, "ambiguous.op.mjs"),
      `export const firstOp = ${STUB_OPERATION_SOURCE("command")};
export const secondOp = ${STUB_OPERATION_SOURCE("query")};`,
      "utf8",
    );

    await expect(loadContexts(root)).rejects.toThrow(/multiple operations/i);
  });

  it("skips non-directory entries and context folders without an operations directory", async () => {
    const root = await createTempDir();
    await writeFile(join(root, "README.md"), "# contexts", "utf8");
    await mkdir(join(root, "empty-context", "domain"), { recursive: true });

    const loaded = await loadContexts(root);

    expect(loaded.operations.size).toBe(0);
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

    await expect(loadContexts(root)).rejects.toThrow(/must export a command\(\) or query\(\)/);
  });

  it("loads default-exported and named policies from context policies directories", async () => {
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
      `export const notifyWarehouse = {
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

  it("loads pages from context pages directories and applies sibling .html template", async () => {
    const root = await createTempDir();
    const pagesDir = join(root, "order-management", "pages");
    await mkdir(pagesDir, { recursive: true });
    await writeFile(
      join(pagesDir, "order-list.page.mjs"),
      `export default {
  kind: "page",
  access: "public",
  input: { parse: (v) => ({ ok: true, value: v }), toIr: () => ({ kind: "object", fields: {} }) },
  data: { parse: (v) => ({ ok: true, value: v }), toIr: () => ({ kind: "object", fields: {} }) },
  errors: {},
  uses: {},
  load: () => ({ ok: true, value: {} }),
  examples: [],
};`,
      "utf8",
    );
    await writeFile(join(pagesDir, "order-list.html"), "<h1>Orders from HTML</h1>", "utf8");
    await writeFile(
      join(pagesDir, "order-detail.page.mjs"),
      `export const detailPage = {
  kind: "page",
  access: "public",
  input: { parse: (v) => ({ ok: true, value: v }), toIr: () => ({ kind: "object", fields: {} }) },
  data: { parse: (v) => ({ ok: true, value: v }), toIr: () => ({ kind: "object", fields: {} }) },
  errors: {},
  uses: {},
  view: (data) => data,
  load: () => ({ ok: true, value: {} }),
  examples: [],
};`,
      "utf8",
    );

    const loaded = await loadContexts(root);

    expect(Array.from(loaded.pages.keys())).toEqual([
      "orderManagement.orderDetail",
      "orderManagement.orderList",
    ]);
    expect(loaded.pages.get("orderManagement.orderList")?.template).toBe(
      "<h1>Orders from HTML</h1>",
    );
    expect(typeof loaded.pages.get("orderManagement.orderDetail")?.view).toBe("function");
  });

  it.each([
    ["template", 'template: "<p>inline</p>"'],
    ["view", "view: (data) => data"],
  ])(
    "throws when a page defines both inline %s and a sibling .html file",
    async (_kind, inlineField) => {
      const root = await createTempDir();
      const pagesDir = join(root, "ordering", "pages");
      await mkdir(pagesDir, { recursive: true });
      await writeFile(
        join(pagesDir, "order-list.page.mjs"),
        `export default {
  kind: "page",
  access: "public",
  input: { parse: (v) => ({ ok: true, value: v }), toIr: () => ({ kind: "object", fields: {} }) },
  data: { parse: (v) => ({ ok: true, value: v }), toIr: () => ({ kind: "object", fields: {} }) },
  errors: {},
  uses: {},
  ${inlineField},
  load: () => ({ ok: true, value: {} }),
  examples: [],
};`,
        "utf8",
      );
      await writeFile(join(pagesDir, "order-list.html"), "<h1>Orders</h1>", "utf8");

      await expect(loadContexts(root)).rejects.toThrow(/both.*html/i);
    },
  );

  async function createTempDir(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "fuchsia-ctx-"));
    tempDirs.push(dir);
    return dir;
  }
});
