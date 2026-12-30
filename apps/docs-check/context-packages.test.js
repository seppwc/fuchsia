import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { checkApp, CLI } from "./check-app.js";
import { createDocumentedApp } from "./documented-app.js";
import { startApp } from "./running-app.js";

const SERVER = `
  import { serve } from "fuchsiajs";
  import { shop } from "./app.ts";
  const { url } = await serve(shop, { port: 0 });
  console.log(url);
`;

const rootDir = createDocumentedApp("context-packages", ["building-blocks/context-packages"]);
const packageDir = join(rootDir, "packages/billing");
cpSync(join(rootDir, "tsconfig.json"), join(packageDir, "tsconfig.json"));

it("passes fuchsia check in the documented context package", async () => {
  const { diagnostics, examples } = await checkApp(packageDir);

  expect(describeAll(diagnostics)).toEqual([]);
  expect(examples).toMatchObject({ failures: [], passed: 2 });
});

describe.each([
  ["from a monorepo", "monorepo-shop", linkPackage],
  ["from npm", "npm-shop", installPackage],
])("the documented app with a context package %s", (_, name, addPackage) => {
  const shopDir = join(rootDir, "apps", name);
  let shop;

  beforeAll(async () => {
    cpSync(join(rootDir, "apps/shop"), shopDir, { recursive: true });
    cpSync(join(rootDir, "tsconfig.json"), join(shopDir, "tsconfig.json"));
    writeFileSync(join(shopDir, "package.json"), JSON.stringify({ name, type: "module" }));
    writeFileSync(join(shopDir, "src/server.ts"), SERVER);
    mkdirSync(join(shopDir, "node_modules/@acme"), { recursive: true });
    addPackage(join(shopDir, "node_modules/@acme/billing"));
    shop = await startApp(shopDir, "");
  });

  afterAll(() => shop?.stop());

  it("passes fuchsia check", async () => {
    const { diagnostics } = await checkApp(shopDir);

    expect(describeAll(diagnostics)).toEqual([]);
  });

  it("serves the context with the options and adapters of the app, which reacts to its event", async () => {
    const response = await issueInvoice(shop.url);

    expect(await response.json()).toEqual({ ok: true, data: { dueInDays: 30 } });
    await vi.waitFor(() => expect(shop.output()).toContain("Invoice inv_1 is on its way."));
  });

  it("still has the context in an app that was built", async () => {
    execFileSync(process.execPath, [CLI, "build"], { cwd: shopDir });
    const built = await startApp(shopDir, "", "dist/server.js");

    const response = await issueInvoice(built.url);
    await built.stop();

    expect(await response.json()).toEqual({ ok: true, data: { dueInDays: 30 } });
  });
});

function linkPackage(target) {
  symlinkSync(packageDir, target, "dir");
}

/** Only what npm would publish: JavaScript, types, and `package.json`. */
function installPackage(target) {
  execFileSync(process.execPath, [CLI, "build", "--context", "billing", "--out", target], {
    cwd: packageDir,
  });
  const exports = "./contexts/billing/package.js";
  writeFileSync(
    join(target, "package.json"),
    JSON.stringify({ name: "@acme/billing", version: "1.0.0", type: "module", exports }),
  );
}

function describeAll(diagnostics) {
  return diagnostics.map(({ file, line, message }) => `${file}:${line} ${message}`);
}

function issueInvoice(url) {
  return fetch(`${url}/rpc/billing.issueInvoice`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ invoiceId: "inv_1" }),
  });
}
