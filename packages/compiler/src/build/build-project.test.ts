import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { buildProject } from "../index";

const APP = 'export const site = { contexts: new URL("./contexts", import.meta.url) };';

describe("buildProject", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a project whose entry is not src/server.ts", () => {
    const projectRoot = createProject({ "server.ts": "export {};" });

    expect(() => buildProject({ projectRoot })).toThrow("Could not find src/server.ts");
  });

  it("compiles modules whose .ts imports run as JavaScript", () => {
    const projectRoot = createProject({
      "src/server.ts": 'import { greet } from "./greet.ts";\nconsole.log(greet("Ada"));',
      "src/greet.ts": "export const greet = (name: string): string => `Hello, ${name}`;",
    });

    const { outDir } = buildProject({ projectRoot });

    const run = spawnSync(process.execPath, [join(outDir, "server.js")], { encoding: "utf8" });
    expect(run.stdout).toBe("Hello, Ada\n");
  });

  it("turns import aliases into paths that run as JavaScript", () => {
    const projectRoot = createProject({
      "src/app.ts": APP,
      "src/server.ts": 'import { greet } from "@/greeting/adapters/greeter.ts";\nawait greet();',
      "src/contexts/greeting/adapters/greeter.ts": `import { name } from "~/name.ts";
import { mark } from "../domain/mark.js";
export const greet = async () => {
  const { greeting } = await import('@/greeting/domain/greeting.ts');
  console.log(greeting + name + mark, "~/name.ts");
};`,
      "src/contexts/greeting/domain/greeting.ts": 'export const greeting = "Hello, ";',
      "src/contexts/greeting/domain/mark.js": 'export { mark } from "~/mark.js";',
      "src/mark.js": 'export const mark = "!";',
      "src/name.ts": 'export const name = "Ada";',
    });

    const { outDir } = buildProject({ projectRoot });

    const run = spawnSync(process.execPath, [join(outDir, "server.js")], { encoding: "utf8" });
    expect(run.stdout).toBe("Hello, Ada! ~/name.ts\n");
  });

  it.each(["index.ts", "index.js"])("turns the name of a context into the path of its %s", (fileName) => {
    const projectRoot = createProject({
      "src/app.ts": APP,
      "src/server.ts": 'import { Greeting } from "@/greeting";\nconsole.log(Greeting);',
      [`src/contexts/greeting/${fileName}`]: 'export const Greeting = "Hello";',
    });

    const { outDir } = buildProject({ projectRoot });

    const run = spawnSync(process.execPath, [join(outDir, "server.js")], { encoding: "utf8" });
    expect(run.stdout).toBe("Hello\n");
  });

  it("copies templates and public files to matching paths", () => {
    const projectRoot = createProject({
      "src/server.ts": "export {};",
      "src/app.ts": APP,
      "src/contexts/site/pages/templates/home.html": "<h1>Home</h1>",
      "public/css/site.css": "body {}",
    });

    const { outDir, copiedTemplates, copiedAssets } = buildProject({ projectRoot });

    expect(copiedTemplates).toEqual([join(outDir, "contexts/site/pages/templates/home.html")]);
    expect(copiedAssets).toEqual([join(outDir, "public/css/site.css")]);
    expect(readFileSync(copiedTemplates[0]!, "utf8")).toBe("<h1>Home</h1>");
  });

  it("gives the app a manifest of its operations, pages, subscribers, sagas, contracts, and adapters", () => {
    const projectRoot = createProject({
      "src/app.ts": APP,
      "src/server.ts": `import { site } from "./app.ts";
console.log(JSON.stringify(site.contexts));`,
      "src/contexts/order-desk/operations/place-order.op.ts": "export const placeOrder = 'op';",
      "src/contexts/order-desk/operations/place-order.op.test.ts": "export {};",
      "src/contexts/order-desk/subscribers/place-order.subscriber.ts": "export const placeOrder = 'subscriber';",
      "src/contexts/order-desk/sagas/fulfil-order/fulfil-order.saga.ts": "export const fulfilOrder = 'saga';",
      "src/contexts/order-desk/index.ts": "export const OrderDesk = 'contract';",
      "src/contexts/order-desk/adapters/sql/orders.adapter.ts": "export const sqlOrders = 'adapter';",
      "src/contexts/order-desk/adapters/rows.ts": "export const toRow = 'helper';",
      "src/contexts/order-desk/ports/clock.ts": "export {};",
    });

    const { outDir } = buildProject({ projectRoot });

    const run = spawnSync(process.execPath, [join(outDir, "server.js")], { encoding: "utf8" });
    expect(JSON.parse(run.stdout)).toEqual({
      operations: { "orderDesk.placeOrder": "op" },
      pages: {},
      subscribers: { "orderDesk.placeOrder": "subscriber" },
      sagas: { "orderDesk.fulfilOrder": "saga" },
      contracts: { orderDesk: "contract" },
      adapterFiles: [{ sqlOrders: "adapter" }],
    });
  });

  it("gives the app a manifest of the pages outside contexts", () => {
    const projectRoot = createProject({
      "src/app.ts": `export const site = {
  pages: new URL("./pages", import.meta.url),
  contexts: new URL("./contexts", import.meta.url),
};`,
      "src/server.ts": `import { site } from "./app.ts";
console.log(JSON.stringify([Object.keys(site.contexts.pages), site.pages]));`,
      "src/contexts/desk/pages/index.page.ts": "export const index = {};",
      "src/pages/index.page.ts": 'export const index = { template: "./index.html" };',
      "src/pages/components/header.ts": "export {};",
    });

    const { outDir } = buildProject({ projectRoot });

    const run = spawnSync(process.execPath, [join(outDir, "server.js")], { encoding: "utf8" });
    expect(JSON.parse(run.stdout)).toEqual([
      ["desk.index"],
      { index: { template: pathToFileURL(join(outDir, "pages/index.html")).href } },
    ]);
  });

  it("resolves the template of a page in the manifest from the file of the page", () => {
    const projectRoot = createProject({
      "src/app.ts": APP,
      "src/server.ts": `import { site } from "./app.ts";
console.log(site.contexts.pages["site.home"].template.href);`,
      "src/contexts/site/pages/home.page.ts": 'export const home = { template: "./home.html" };',
    });

    const { outDir } = buildProject({ projectRoot });

    const run = spawnSync(process.execPath, [join(outDir, "server.js")], { encoding: "utf8" });
    expect(run.stdout.trim()).toBe(
      pathToFileURL(join(outDir, "contexts/site/pages/home.html")).href,
    );
  });

  it.each<{ files: Record<string, string>; message: string }>([
    { files: {}, message: "Could not find src/app.ts" },
    {
      files: { "src/app.ts": 'const dir = "./contexts";\nexport const site = { contexts: dir };' },
      message: 'must pass `contexts: new URL("./contexts", import.meta.url)`',
    },
    {
      files: { "src/app.ts": APP, "src/pages/index.page.ts": "export const index = {};" },
      message: 'must pass `pages: new URL("./pages", import.meta.url)`',
    },
    { files: { "src/app.ts": APP, "src/manifest.ts": "export {};" }, message: "Rename src/manifest.ts" },
    {
      files: { "src/app.ts": APP, "src/contexts/site/operations/home.ts": "export {};" },
      message: "Unexpected file",
    },
  ])("rejects contexts it cannot put in a manifest: $message", ({ files, message }) => {
    const projectRoot = createProject({
      "src/server.ts": "export {};",
      "src/contexts/site/events.ts": "export {};",
      ...files,
    });

    expect(() => buildProject({ projectRoot })).toThrow(message);
  });

  it("leaves out tests and removes files from the previous build", () => {
    const projectRoot = createProject({
      "src/server.ts": "export {};",
      "src/server.test.ts": "export {};",
      "src/removed.ts": "export {};",
    });
    buildProject({ projectRoot });
    rmSync(join(projectRoot, "src/removed.ts"));

    const { outDir, emittedFiles } = buildProject({ projectRoot });

    expect(emittedFiles).toEqual([join(outDir, "server.js")]);
    expect(existsSync(join(outDir, "removed.js"))).toBe(false);
  });

  it("keeps the previous build when a file has a syntax error", () => {
    const projectRoot = createProject({ "src/server.ts": "export {};" });
    const { outDir } = buildProject({ projectRoot });
    writeFileSync(join(projectRoot, "src/server.ts"), "const = 1;", "utf8");

    expect(() => buildProject({ projectRoot })).toThrow(/Could not compile .*server\.ts/);
    expect(existsSync(join(outDir, "server.js"))).toBe(true);
  });

  it.each([
    [".", /must not overlap/],
    ["src/out", /must not overlap/],
    ["public", /must not overlap/],
    ["notes", /is not empty/],
  ])("refuses to replace %s with build output", (outDir, message) => {
    const projectRoot = createProject({
      "src/server.ts": "export {};",
      "notes/todo.txt": "keep me",
    });

    expect(() => buildProject({ projectRoot, outDir })).toThrow(message);
    expect(existsSync(join(projectRoot, "notes/todo.txt"))).toBe(true);
  });

  function createProject(files: Record<string, string>): string {
    const projectRoot = realpathSync(mkdtempSync(join(tmpdir(), "fuchsia-build-project-")));
    tempDirs.push(projectRoot);
    writeFileSync(join(projectRoot, "package.json"), '{ "type": "module" }', "utf8");
    for (const [relativePath, content] of Object.entries(files)) {
      const filePath = join(projectRoot, relativePath);
      mkdirSync(dirname(filePath), { recursive: true });
      writeFileSync(filePath, content, "utf8");
    }
    return projectRoot;
  }
});
