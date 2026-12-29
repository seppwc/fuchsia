import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, adapterIoRule } from "../../index";

describe("adapter I/O", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ['Layer "access" in context "ordering"', "src/contexts/ordering/access/owner.ts"],
    ['Layer "operations" in context "ordering"', "src/contexts/ordering/operations/pay.op.ts"],
    ['Layer "pages" in context "ordering"', "src/contexts/ordering/pages/orders.page.ts"],
    ['Layer "subscribers" in context "ordering"', "src/contexts/ordering/subscribers/pay.subscriber.ts"],
    ['Layer "sagas" in context "ordering"', "src/contexts/ordering/sagas/fulfil/steps/pay.step.ts"],
    ["src/pages/", "src/pages/about.page.ts"],
  ])("is rejected in %s", (place, path) => {
    const messages = check(path, 'export const load = () => fetch("https://example.com");\n');

    expect(messages).toEqual([`${place} cannot use fetch; only adapters may.`]);
  });

  it.each([
    ["fetch", 'export const load = () => globalThis.fetch("https://example.com");\n'],
    ["fetch", "export const request = fetch;\n"],
    ["WebSocket", 'export const socket = new WebSocket("wss://example.com");\n'],
    ["process.env", "export const url = process.env.API_URL;\n"],
    ["process.getBuiltinModule", 'export const fs = process.getBuiltinModule("node:fs");\n'],
  ])("is rejected for %s in: %s", (name, source) => {
    const messages = check("src/contexts/ordering/operations/pay.op.ts", source);

    expect(messages).toEqual([expect.stringContaining(`cannot use ${name}; only adapters may.`)]);
  });

  it.each([
    ["src/contexts/ordering/adapters/payments.ts", 'export const pay = () => fetch("https://example.com");\n'],
    ["src/contexts/ordering/operations/pay.op.test.ts", 'export const pay = () => fetch("https://example.com");\n'],
    ["src/app.ts", "export const secret = process.env.SECRET;\n"],
    [
      "src/contexts/ordering/operations/pay.op.ts",
      "export const run = (orders: { fetch(): void; process: string }) => [orders.fetch(), orders.process];\n",
    ],
    [
      "src/contexts/ordering/operations/pay.op.ts",
      "export const run = (process: { env: string }) => process.env;\n",
    ],
  ])("is allowed in %s: %s", (path, source) => {
    const messages = check(path, source);

    expect(messages).toEqual([]);
  });

  function check(path: string, source: string): string[] {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-adapter-io-"));
    tempDirs.push(projectDir);
    const tsconfig = JSON.stringify({ include: ["src"] });
    const files = { "tsconfig.json": tsconfig, [path]: source };
    for (const [filePath, content] of Object.entries(files)) {
      const target = join(projectDir, filePath);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return checkProject(projectDir, { rules: [adapterIoRule], typeCheck: false }).map(
      ({ message }) => message,
    );
  }
});
