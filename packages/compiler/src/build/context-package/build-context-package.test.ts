import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildContextPackage } from "../../index";

const TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "Bundler",
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    types: [],
    lib: ["ES2022", "DOM"],
    paths: { "@/*": ["./src/contexts/*"], "~/*": ["./src/*"] },
  },
  include: ["src"],
});
const PACKAGE = 'export const billing = { context: new URL(".", import.meta.url) };';

const CORE_PACKAGE = resolve(__dirname, "../../../../core");
const INVOICE_SOURCE = `
  import { aggregate, entity, event, factory, strategy, t, value } from "fuchsiajs";
  export const Money = value("Money", t.object({ cents: t.int() }), {
    double: ({ value, create }) => create({ cents: value.cents * 2 }),
  });
  export const Line = entity("Line", t.object({ id: t.string(), price: Money }), {
    free: ({ update }) => update({ price: { cents: 0 } }),
  });
  export const Discount = strategy("Discount", {
    input: t.object({ cents: t.int() }),
    output: t.int(),
    variants: { none: ({ cents }) => cents },
  });
  export const InvoiceIssued = event("InvoiceIssued", t.object({ id: t.string() }));
  export const Invoice = aggregate("Invoice", {
    state: t.object({ id: t.string(), total: Money, line: Line }),
    errors: { alreadyIssued: t.void() },
    actions: {
      issue({ state, emit, fail }, isIssued: boolean) {
        if (isIssued) return fail.alreadyIssued();
        emit(InvoiceIssued.create({ id: state.id }));
        return state;
      },
    },
  });
  export const InvoiceFactory = factory("InvoiceFactory", {
    creates: { Invoice },
    errors: { emptyId: t.void() },
    methods: {
      draft({ create, fail }, id: string) {
        if (id === "") return fail.emptyId();
        const price = { cents: 1 };
        return create.Invoice({ id, total: price, line: { id, price } });
      },
    },
  });
`;

describe("buildContextPackage", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("contains the context and what it imports, but no other files of the project", () => {
    const projectRoot = createProject({
      "src/app.ts": "export {};",
      "src/shared/round.ts": "export const round = (amount: number) => Math.round(amount);",
      "src/shared/unused.ts": "export {};",
      "src/contexts/shipping/domain/parcel.ts": "export {};",
      "src/contexts/billing/domain/price.ts": 'export { round } from "~/shared/round.ts";',
      "src/contexts/billing/domain/price.test.ts": "export {};",
      "src/contexts/billing/adapters/sql.adapter.ts": 'import "pg";',
      "src/contexts/billing/pages/invoice.html": "<p></p>",
    });

    const { outDir, emittedFiles } = buildContextPackage({ projectRoot, context: "billing" });

    expect(emittedFiles.map((file) => relative(outDir, file).split(sep).join("/")).sort()).toEqual([
      "contexts/billing/domain/price.d.ts",
      "contexts/billing/domain/price.js",
      "contexts/billing/package.d.ts",
      "contexts/billing/package.js",
      "contexts/billing/pages/invoice.html",
      "manifest.js",
      "shared/round.d.ts",
      "shared/round.js",
    ]);
  });

  it("replaces import aliases in the code and in the types", () => {
    const projectRoot = createProject({
      "src/shared/money.ts": "export interface Money { readonly cents: number }",
      "src/contexts/billing/domain/price.ts":
        'import type { Money } from "~/shared/money.ts";\nexport const free = (): Money => ({ cents: 0 });',
      "src/contexts/billing/domain/invoice.ts":
        'import { free } from "@/billing/domain/price.ts";\nexport const total = free();',
    });

    const { outDir } = buildContextPackage({ projectRoot, context: "billing" });

    const code = readFileSync(join(outDir, "contexts/billing/domain/invoice.js"), "utf8");
    const types = readFileSync(join(outDir, "contexts/billing/domain/invoice.d.ts"), "utf8");
    expect(code).toContain('from "./price.js"');
    expect(types).not.toMatch(/"[@~]\//);
  });

  it("can write the types of every definition of fuchsiajs", () => {
    const projectRoot = createProject({
      "src/contexts/billing/domain/invoice.ts": INVOICE_SOURCE,
      "src/contexts/billing/ports/invoices.ts": `
        import { readPort, repository, writePort } from "fuchsiajs";
        import { Invoice } from "../domain/invoice.ts";
        export const Invoices = repository(Invoice);
        export const Clock = readPort<{ now(): number }>("Clock");
        export const Mail = writePort<{ send(text: string): Promise<void> }>("Mail");
      `,
      "src/contexts/billing/schemas.ts": `
        import { t } from "fuchsiajs";
        export const findSchema = {
          input: t.object({ id: t.string().min(1), page: t.optional(t.int().min(0)), rate: t.number() }),
          output: t.nullable(t.array(t.object({ id: t.id("invoice") }))),
          errors: { missing: t.void() },
        };
        export const limits = { name: t.string(), page: t.int(), rate: t.number(), note: t.optional(t.string()) };
      `,
      "src/contexts/billing/index.ts": `
        import { contract } from "fuchsiajs";
        import { InvoiceIssued } from "./domain/invoice.ts";
        import { findSchema } from "./schemas.ts";
        export const Billing = contract("billing", { methods: { find: findSchema }, events: { InvoiceIssued } });
      `,
      "src/contexts/billing/subscribers/send-invoice.subscriber.ts": `
        import { subscriber } from "fuchsiajs";
        import { InvoiceIssued } from "../domain/invoice.ts";
        import { Invoices, Mail } from "../ports/invoices.ts";
        export const sendInvoice = subscriber({
          on: InvoiceIssued,
          uses: { invoices: Invoices, mail: Mail },
          run: async () => undefined,
        });
      `,
      "src/contexts/billing/sagas/collect/steps/remind.step.ts": `
        import { step, t } from "fuchsiajs";
        import { Mail } from "../../../ports/invoices.ts";
        export const remind = step("remind", {
          state: t.object({ id: t.string() }),
          errors: { refused: t.void() },
          uses: { mail: Mail },
          run: async ({ state, ok }) => ok(state),
          undo: "none",
        });
      `,
    });
    mkdirSync(join(projectRoot, "node_modules"));
    symlinkSync(CORE_PACKAGE, join(projectRoot, "node_modules/fuchsiajs"), "dir");

    const { outDir } = buildContextPackage({ projectRoot, context: "billing" });

    const types = readFileSync(join(outDir, "contexts/billing/domain/invoice.d.ts"), "utf8");
    expect(types).toContain('import("fuchsiajs").AggregateDefinition<"Invoice"');
  });

  it.each<{ files: Record<string, string>; message: string }>([
    {
      files: {
        "src/contexts/accounts/index.ts": "export const Accounts = 1;",
        "src/contexts/billing/adapters/names.ts": 'export { Accounts } from "@/accounts/index.ts";',
      },
      message:
        '"src/contexts/billing/adapters/names.ts" imports the context "accounts", which is not in the package.',
    },
    {
      files: {
        "lib/io.ts": "export const io = 1;",
        "src/contexts/billing/adapters/io.ts": 'export { io } from "../../../../lib/io.ts";',
      },
      message: "which is outside src/",
    },
    {
      files: { "src/contexts/billing/domain/price.ts": 'export const price: number = "free";' },
      message: "Type 'string' is not assignable to type 'number'",
    },
    {
      files: { "src/contexts/billing/helpers.ts": "export {};" },
      message: "Unexpected file",
    },
    {
      files: { "src/contexts/billing/package.ts": PACKAGE.replace('"."', '"../billing/"') },
      message: 'package.ts must pass `context: new URL(".", import.meta.url)`',
    },
  ])("keeps the previous build when it fails: $message", ({ files, message }) => {
    const projectRoot = createProject({
      "dist/contexts/billing/package.js": "previous",
      ...files,
    });

    expect(() => buildContextPackage({ projectRoot, context: "billing" })).toThrow(message);
    expect(readFileSync(join(projectRoot, "dist/contexts/billing/package.js"), "utf8")).toBe(
      "previous",
    );
  });

  it("does not delete a directory that it did not build", () => {
    const projectRoot = createProject({ "dist/notes.txt": "mine" });

    expect(() => buildContextPackage({ projectRoot, context: "billing" })).toThrow("is not empty");
    expect(existsSync(join(projectRoot, "dist/notes.txt"))).toBe(true);
  });

  it.each([
    ["shipping", "Could not find src/contexts/shipping/package.ts"],
    ["../billing", "is not the kebab-case name of a folder"],
  ])("rejects the context %s", (context, message) => {
    const projectRoot = createProject({});

    expect(() => buildContextPackage({ projectRoot, context })).toThrow(message);
  });

  function createProject(files: Record<string, string>): string {
    const projectRoot = mkdtempSync(join(tmpdir(), "fuchsia-context-package-"));
    tempDirs.push(projectRoot);
    const allFiles = {
      "tsconfig.json": TSCONFIG,
      "src/contexts/billing/package.ts": PACKAGE,
      ...files,
    };
    for (const [path, content] of Object.entries(allFiles)) {
      mkdirSync(dirname(join(projectRoot, path)), { recursive: true });
      writeFileSync(join(projectRoot, path), content);
    }
    return projectRoot;
  }
});
