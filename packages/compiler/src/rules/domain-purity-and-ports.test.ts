import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");

describe("domain-purity and port-usage rules", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects fs, http, Date.now, and Math.random in domain/", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/bad-domain.ts": `
        import fs from "node:fs";
        import http from "http";
        export function impure() {
          const now = Date.now();
          const rand = Math.random();
          return { fs, http, now, rand };
        }
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    const domainIoDiagnostics = diagnostics.filter((d) => d.rule === "no-domain-io");
    expect(domainIoDiagnostics).toHaveLength(4);
    expect(domainIoDiagnostics.map((d) => d.message)).toEqual([
      expect.stringContaining("node:fs"),
      expect.stringContaining("http"),
      expect.stringContaining("Date.now"),
      expect.stringContaining("Math.random"),
    ]);
  });

  it.each([
    ["domain/order.ts", "fuchsiajs/internal"],
    ["domain/order.ts", "fuchsiajs/runtime"],
    ["operations/place-order.op.ts", "fuchsiajs/internal"],
    ["operations/place-order.op.ts", "fuchsiajs/runtime"],
  ])("rejects in %s an import of %s", (path, entryPoint) => {
    const projectDir = createTempProject(tempDirs, {
      [`src/contexts/ordering/${path}`]: `import { something } from "${entryPoint}";`,
    });

    const messages = checkProject(projectDir, { typeCheck: false }).map(({ message }) => message);

    expect(messages).toContainEqual(expect.stringContaining(`"${entryPoint}"`));
  });

  it("allows fuchsiajs/runtime in adapters and outside contexts", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/adapters/context-files.ts": 'import { loadContexts } from "fuchsiajs/runtime";',
      "src/relay.ts": 'import { OutboxRelay } from "fuchsiajs/runtime";',
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    expect(diagnostics).toEqual([]);
  });

  it("allows pure domain code including deterministic Date(timestamp)", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": `
        import { aggregate, t } from "fuchsiajs";
        export const Order = aggregate("Order", {
          state: t.object({ id: t.id("order"), createdAt: t.date() }),
          errors: {},
          actions: {},
        });
        export function fromEpoch(ms: number): Date {
          return new Date(ms);
        }
      `,
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics.filter((d) => d.rule === "no-domain-io")).toEqual([]);
  });

  it("rejects repository or write port in query/page", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": `
        import { aggregate, t } from "fuchsiajs";
        export const Order = aggregate("Order", {
          state: t.object({ id: t.id("order") }),
          errors: {},
          actions: {},
        });
      `,
      "src/contexts/ordering/ports/order-ports.ts": `
        import { writePort, readPort, repository } from "fuchsiajs";
        import { Order } from "../domain/order";
        export const orderRepo = repository(Order);
        export const emailPort = writePort<{ send(): Promise<void> }>("EmailPort");
        export const orderViews = readPort<{ byId(id: string): Promise<string | null> }>("OrderViews");
      `,
      "src/contexts/ordering/operations/get-order.op.ts": `
        import { query, t } from "fuchsiajs";
        import { emailPort, orderRepo, orderViews } from "../ports/order-ports";
        export const getOrder = query({
          access: "public",
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
            errors: {},
          },
          uses: { orders: orderRepo, email: emailPort, views: orderViews } as never,
          examples: [{ name: "ok", input: { id: "1" }, actor: null, expect: { output: { id: "1" } } }],
          async run({ input, ok }) {
            return ok({ id: input.id });
          },
        });
      `,
      "src/contexts/ordering/pages/orders.page.ts": `
        import { page, t } from "fuchsiajs";
        import { orderRepo, orderViews } from "../ports/order-ports";
        export const orders = page({
          access: "public",
          input: t.object({}),
          uses: { orders: orderRepo, views: orderViews },
          async load({ ok }: { ok: (d: unknown) => unknown }) {
            return ok({});
          },
          view: () => "<p>orders</p>",
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    const readPortDiagnostics = diagnostics.filter((d) => d.rule === "read-port-only");
    expect(readPortDiagnostics).toHaveLength(3);
    expect(readPortDiagnostics.map((d) => d.message)).toEqual([
      expect.stringContaining("orders"),
      expect.stringContaining("email"),
      expect.stringContaining("orders"),
    ]);
  });

  it("rejects saving more than one aggregate in a command", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": `
        import { aggregate, t } from "fuchsiajs";
        export const Order = aggregate("Order", {
          state: t.object({ id: t.id("order") }),
          errors: {},
          actions: {},
        });
        export const Payment = aggregate("Payment", {
          state: t.object({ id: t.id("order") }),
          errors: {},
          actions: {},
        });
      `,
      "src/contexts/ordering/ports/order-ports.ts": `
        import { repository } from "fuchsiajs";
        import { Order, Payment } from "../domain/order";
        export const orderRepo = repository(Order);
        export const paymentRepo = repository(Payment);
      `,
      "src/contexts/ordering/operations/two-saves.op.ts": `
        import { command, t } from "fuchsiajs";
        import { Order, Payment } from "../domain/order";
        import { orderRepo, paymentRepo } from "../ports/order-ports";
        export const twoSaves = command({
          access: "public",
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
            errors: {},
          },
          uses: { orders: orderRepo, payments: paymentRepo },
          examples: [{ name: "ok", input: { id: "1" }, actor: null, expect: { output: { id: "1" } } }],
          async run({ input, uses, ok }) {
            const order = Order.create({ id: input.id });
            const payment = Payment.create({ id: input.id });
            await uses.orders.save(order);
            await uses.payments.save(payment);
            return ok({ id: input.id });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir);

    const saveDiagnostics = diagnostics.filter((d) => d.rule === "single-save");
    expect(saveDiagnostics).toHaveLength(1);
    expect(saveDiagnostics[0]!.message).toContain("at most one aggregate");
  });

  it("allows saving a single aggregate alongside non-repository write port calls", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": `
        import { aggregate, t } from "fuchsiajs";
        export const Order = aggregate("Order", {
          state: t.object({ id: t.id("order") }),
          errors: {},
          actions: {},
        });
      `,
      "src/contexts/ordering/ports/order-ports.ts": `
        import { writePort, repository } from "fuchsiajs";
        import { Order } from "../domain/order";
        export const orderRepo = repository(Order);
        export const auditPort = writePort<{ save(msg: string): Promise<void> }>("AuditPort");
      `,
      "src/contexts/ordering/operations/one-save.op.ts": `
        import { command, t } from "fuchsiajs";
        import { Order } from "../domain/order";
        import { auditPort, orderRepo } from "../ports/order-ports";
        export const oneSave = command({
          access: "public",
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
            errors: {},
          },
          uses: { orders: orderRepo, audit: auditPort },
          examples: [{ name: "ok", input: { id: "1" }, actor: null, expect: { output: { id: "1" } } }],
          async run({ input, uses, ok }) {
            const order = Order.create({ id: input.id });
            await uses.orders.save(order);
            await uses.audit.save("saved");
            return ok({ id: input.id });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics.filter((d) => d.rule === "single-save")).toEqual([]);
  });

  it("rejects actor.role in page load", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/pages/admin.page.ts": `
        import { page, t } from "fuchsiajs";
        export const admin = page({
          access: "public",
          input: t.object({}),
          uses: {},
          async load({ actor, ok }: { actor: { role: string }; ok: (d: unknown) => unknown }) {
            return ok({ role: actor.role });
          },
          view: () => "<p>role</p>",
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    const roleDiagnostics = diagnostics.filter(
      (d) => d.rule === "operation-rules" && d.message.includes("actor.role"),
    );
    expect(roleDiagnostics).toHaveLength(1);
    expect(roleDiagnostics[0]!.message).toContain("load()");
  });

  it("rejects ctx.actor.role in page load", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/pages/admin.page.ts": `
        import { page, t } from "fuchsiajs";
        export const admin = page({
          access: "public",
          input: t.object({}),
          uses: {},
          async load(ctx: { actor: { role: string }; ok: (d: unknown) => unknown }) {
            return ctx.ok({ role: ctx.actor.role });
          },
          view: () => "<p>role</p>",
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    const roleDiagnostics = diagnostics.filter(
      (d) => d.rule === "operation-rules" && d.message.includes("actor.role"),
    );
    expect(roleDiagnostics).toHaveLength(1);
  });

  it("rejects require(), dynamic import(), fetch, new Date(), crypto.randomUUID(), and process.* in domain/", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/impure-calls.ts": `
        export async function impure() {
          const fs = require("node:fs");
          const path = await import("path");
          const res = fetch("https://example.com");
          const now = new Date();
          const id = crypto.randomUUID();
          const env = process.env;
          return { fs, path, res, now, id, env };
        }
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    const domainIoDiagnostics = diagnostics.filter((d) => d.rule === "no-domain-io");
    expect(domainIoDiagnostics).toHaveLength(6);
    expect(domainIoDiagnostics.map((d) => d.message)).toEqual([
      expect.stringContaining("node:fs"),
      expect.stringContaining("path"),
      expect.stringContaining("fetch"),
      expect.stringContaining("new Date()"),
      expect.stringContaining("crypto.randomUUID"),
      expect.stringContaining("process.env"),
    ]);
  });

  it("rejects repository or write port in guard()", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": `
        import { aggregate, t } from "fuchsiajs";
        export const Order = aggregate("Order", {
          state: t.object({ id: t.id("order") }),
          errors: {},
          actions: {},
        });
      `,
      "src/contexts/ordering/ports/order-ports.ts": `
        import { writePort, readPort, repository } from "fuchsiajs";
        import { Order } from "../domain/order";
        export const orderRepo = repository(Order);
        export const emailPort = writePort<{ send(): Promise<void> }>("EmailPort");
        export const orderViews = readPort<{ byId(id: string): Promise<string | null> }>("OrderViews");
      `,
      "src/contexts/ordering/operations/guarded.op.ts": `
        import { guard, query, t } from "fuchsiajs";
        import { emailPort, orderRepo, orderViews } from "../ports/order-ports";
        const orderGuard = guard({
          access: "public",
          input: t.object({ id: t.string() }),
          uses: { orders: orderRepo, email: emailPort, views: orderViews } as never,
          check: () => ({ id: "1" }),
        });
        export const guarded = query({
          access: orderGuard,
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
            errors: {},
          },
          uses: {},
          examples: [{ name: "ok", input: { id: "1" }, actor: null, expect: { output: { id: "1" } } }],
          run: ({ input, ok }) => ok({ id: input.id }),
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    const readPortDiagnostics = diagnostics.filter((d) => d.rule === "read-port-only");
    expect(readPortDiagnostics).toHaveLength(2);
    expect(readPortDiagnostics.map((d) => d.message)).toEqual([
      "guard() uses.orders must be a readPort; repositories are forbidden in guard().",
      "guard() uses.email must be a readPort; write ports are forbidden in guard().",
    ]);
  });

  it("rejects saving more than one aggregate when uses is destructured", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": `
        import { aggregate, t } from "fuchsiajs";
        export const Order = aggregate("Order", {
          state: t.object({ id: t.id("order") }),
          errors: {},
          actions: {},
        });
        export const Payment = aggregate("Payment", {
          state: t.object({ id: t.id("order") }),
          errors: {},
          actions: {},
        });
      `,
      "src/contexts/ordering/ports/order-ports.ts": `
        import { repository } from "fuchsiajs";
        import { Order, Payment } from "../domain/order";
        export const orderRepo = repository(Order);
        export const paymentRepo = repository(Payment);
      `,
      "src/contexts/ordering/operations/destructured-saves.op.ts": `
        import { command, t } from "fuchsiajs";
        import { Order, Payment } from "../domain/order";
        import { orderRepo, paymentRepo } from "../ports/order-ports";
        export const destructuredSaves = command({
          access: "public",
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
            errors: {},
          },
          uses: { orders: orderRepo, payments: paymentRepo },
          examples: [{ name: "ok", input: { id: "1" }, actor: null, expect: { output: { id: "1" } } }],
          async run({ input, uses, ok }) {
            const { orders, payments } = uses;
            const order = Order.create({ id: input.id });
            const payment = Payment.create({ id: input.id });
            await orders.save(order);
            await payments.save(payment);
            return ok({ id: input.id });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir);

    const saveDiagnostics = diagnostics.filter((d) => d.rule === "single-save");
    expect(saveDiagnostics).toHaveLength(1);
    expect(saveDiagnostics[0]!.message).toContain("at most one aggregate");
  });

  it.each([
    ['import dayjs from "dayjs";\nexport const today = dayjs;', 'must not import "dayjs"'],
    ['import { readPort } from "fuchsiajs";\nexport const p = readPort;', 'must not import "readPort"'],
    ['import * as fuchsia from "fuchsiajs";\nexport const f = fuchsia;', 'must not import "*"'],
    ["const clock = Date.now;\nexport const now = () => clock();", "must not use Date.now"],
    ["export const now = () => globalThis.Date.now();", "must not use Date.now"],
    ["const send = fetch;\nexport const ping = () => send(\"/\");", "must not use fetch"],
  ])("rejects impure domain code: %s", (source, expectedMessage) => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/impure.ts": source,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    expect(diagnostics.map((d) => d.message)).toEqual([expect.stringContaining(expectedMessage)]);
  });

  it("allows types from the framework and names that only look like globals", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": `
        import { t, type Id } from "fuchsiajs";
        import { Infer } from "fuchsiajs";
        const Step = t.object({ process: t.string() });
        export const describe = (process: Infer<typeof Step>, id: Id<"order">) =>
          process.process + id;
      `,
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics).toEqual([]);
  });

  it("allows port declarations and types in ports/", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": `
        import { aggregate, t } from "fuchsiajs";
        export const Order = aggregate("Order", {
          state: t.object({ id: t.id("order") }),
          errors: {},
          actions: {},
        });
      `,
      "src/contexts/ordering/ports/ports.ts": `
        import { readPort, repository, writePort, type Id } from "fuchsiajs";
        import { Order } from "../domain/order";
        export interface Receipt { orderId: Id<"order"> }
        export type Currency = "USD" | "EUR";
        export const OrderRepository = repository(Order);
        export const ExchangeRates = readPort<{ rateOf(currency: Currency): Promise<number> }>("ExchangeRates");
        export const Mailer = writePort<{ send(receipt: Receipt): Promise<void> }>("Mailer");
      `,
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics).toEqual([]);
  });

  it.each([
    "export function calculateTax(cents: number) { return cents * 0.2; }",
    "export const calculateTax = (cents: number) => cents * 0.2;",
    "export class Mailer { send() {} }",
    'const rates = { USD: 1 };',
    'console.log("loaded");',
    'export const Rates = readPort<{ get(): number }>(["Ra", "tes"].join(""));',
    'export const RatesReader = adapter(Rates, { get: () => 1 });',
  ])("rejects logic in ports/: %s", (statement) => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/ports/rates.ts": `export type Rate = number;\n${statement}\n`,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    expect(diagnostics).toEqual([
      expect.objectContaining({ rule: "port-declaration", line: 2 }),
    ]);
  });

  it.each([
    'import { readFileSync } from "node:fs";',
    'import type { Pool } from "pg";',
    'export type Pool = import("pg").Pool;',
  ])("rejects a port that depends on a package: %s", (statement) => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/ports/database.ts": `${statement}\nexport {};\n`,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    expect(diagnostics.map((d) => d.message)).toEqual([
      expect.stringContaining("Ports must not import"),
    ]);
  });
});

function createTempProject(
  tempDirs: string[],
  files: Record<string, string>,
): string {
  const dir = mkdtempSync(join(tmpdir(), "fuchsia-compiler-domain-ports-"));
  tempDirs.push(dir);

  const tsconfig = {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      paths: {
        "fuchsiajs": [CORE_ENTRY],
      },
    },
    include: ["src"],
  };
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(tsconfig, null, 2), "utf8");

  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = join(dir, relativePath);
    mkdirSync(join(fullPath, ".."), { recursive: true });
    writeFileSync(fullPath, content, "utf8");
  }

  return dir;
}
