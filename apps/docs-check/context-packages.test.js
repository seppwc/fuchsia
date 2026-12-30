import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkApp, CLI } from "./check-app.js";
import { createDocumentedApp } from "./documented-app.js";
import { startApp } from "./running-app.js";

const SERVER = `
  import { serve } from "fuchsiajs";
  import { shop } from "./app.ts";
  const { url } = await serve(shop, { port: 0 });
  console.log(url);
`;

describe("the context package in the documentation", () => {
  const rootDir = createDocumentedApp("context-packages", ["building-blocks/context-packages"]);
  const packageDir = join(rootDir, "packages/billing");
  const shopDir = join(rootDir, "apps/shop");
  let shop;

  beforeAll(async () => {
    for (const projectDir of [packageDir, shopDir]) {
      copyFileSync(join(rootDir, "tsconfig.json"), join(projectDir, "tsconfig.json"));
    }
    writeFileSync(join(shopDir, "package.json"), JSON.stringify({ name: "shop", type: "module" }));
    writeFileSync(join(shopDir, "src/server.ts"), SERVER);
    mkdirSync(join(shopDir, "node_modules/@acme"), { recursive: true });
    symlinkSync(packageDir, join(shopDir, "node_modules/@acme/billing"), "dir");
    shop = await startApp(shopDir, "");
  });

  afterAll(() => shop?.stop());

  it.each([
    ["the package", packageDir],
    ["the app that uses it", shopDir],
  ])("passes fuchsia check in %s", async (_, projectDir) => {
    const { diagnostics, examples } = await checkApp(projectDir);

    expect(diagnostics.map(({ file, line, message }) => `${file}:${line} ${message}`)).toEqual([]);
    expect(examples.failures).toEqual([]);
  });

  it("still has the context in an app that was built", async () => {
    execFileSync(process.execPath, [CLI, "build"], { cwd: shopDir });
    const built = await startApp(shopDir, "", "dist/server.js");

    const response = await issueInvoice(built.url);
    await built.stop();

    expect(await response.json()).toEqual({ ok: true, data: { dueInDays: 30 } });
  });

  it("serves the context with the options and adapters of the app, which reacts to its event", async () => {
    const response = await issueInvoice(shop.url);

    expect(await response.json()).toEqual({ ok: true, data: { dueInDays: 30 } });
    expect(shop.output()).toContain("Invoice inv_1 is on its way.");
  });

  function issueInvoice(url) {
    return fetch(`${url}/rpc/billing.issueInvoice`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ invoiceId: "inv_1" }),
    });
  }
});
