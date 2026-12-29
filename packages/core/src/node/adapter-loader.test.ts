import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { adapter, app, createRequestHandler, readPort } from "../index";
import { loadAdapters } from "./adapter-loader";

const CORE_ENTRY = resolve(__dirname, "../index.ts");

const NameLookup = readPort<{ name(): string }>("NameLookup");

describe("loadAdapters", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("finds every adapter in .adapter files, and leaves out other files", async () => {
    const contextsDir = createContexts({
      "people/ports.ts": "",
      "people/adapters/sql-people.adapter.ts": `${adapterSource("First")}${adapterSource("Second")}export const reset = () => {};`,
      "people/adapters/remote/http-people.adapter.ts": adapterSource("Third"),
      "people/adapters/other-people.ts": 'throw new Error("must not be loaded");',
      "people/adapters/sql-people.adapter.test.ts": 'throw new Error("must not be loaded");',
    });

    const adapters = await loadAdapters(contextsDir);

    expect(adapters.map(({ port }) => port.name)).toEqual(["Third", "First", "Second"]);
  });

  it("refuses a file without an adapter", async () => {
    const contextsDir = createContexts({
      "people/adapters/sql-people.adapter.ts": "export const people = {};",
    });

    await expect(loadAdapters(contextsDir)).rejects.toThrow("must export at least one adapter()");
  });

  it("refuses two files with an adapter for one port", async () => {
    const contextsDir = createContexts({
      "people/ports/names.ts": `import { readPort } from ${JSON.stringify(CORE_ENTRY)};\nexport const Names = readPort("Names");`,
      "people/adapters/a.adapter.ts": namesAdapter("A"),
      "people/adapters/b.adapter.ts": namesAdapter("B"),
    });

    await expect(loadAdapters(contextsDir)).rejects.toThrow('Port "Names" has more than one adapter.');
  });

  it("serves an app with the adapters it finds", async () => {
    const response = await askForName(createPeople(), []);

    expect(response).toEqual({ ok: true, data: "found" });
  });

  it("prefers the adapter that the app lists", async () => {
    const contextsDir = createPeople();
    const { NameLookup: Port } = (await import(
      pathToFileURL(join(contextsDir, "people/ports/name-lookup.ts")).href
    )) as { NameLookup: typeof NameLookup };

    const response = await askForName(contextsDir, [adapter(Port, { name: () => "listed" })]);

    expect(response).toEqual({ ok: true, data: "listed" });
  });

  it("uses the adapter files of contexts that are already loaded", async () => {
    const file = { names: adapter(NameLookup, { name: () => "Ada" }), reset: () => undefined };

    await expect(createRequestHandler(app({ contexts: { adapterFiles: [file] } }))).resolves.toBeTypeOf("function");
    await expect(createRequestHandler(app({ contexts: { adapterFiles: [file, file] } }))).rejects.toThrow(
      'Port "NameLookup" has more than one adapter.',
    );
  });

  function adapterSource(port: string): string {
    return `
      import { adapter as adapt${port}, readPort as port${port} } from ${JSON.stringify(CORE_ENTRY)};
      export const ${port.toLowerCase()} = adapt${port}(port${port}("${port}"), {});
    `;
  }

  function namesAdapter(name: string): string {
    return `
      import { adapter } from ${JSON.stringify(CORE_ENTRY)};
      import { Names } from "../ports/names.ts";
      export const names${name} = adapter(Names, {});
    `;
  }

  function createPeople(): string {
    return createContexts({
      "people/ports/name-lookup.ts": `
        import { readPort } from ${JSON.stringify(CORE_ENTRY)};
        export const NameLookup = readPort("NameLookup");
      `,
      "people/adapters/found-names.adapter.ts": `
        import { adapter } from ${JSON.stringify(CORE_ENTRY)};
        import { NameLookup } from "../ports/name-lookup.ts";
        export const foundNames = adapter(NameLookup, { name: () => "found" });
      `,
      "people/operations/get-name.op.ts": `
        import { query, t } from ${JSON.stringify(CORE_ENTRY)};
        import { NameLookup } from "../ports/name-lookup.ts";
        export const getName = query({
          access: "public",
          schema: { input: t.object({}), output: t.string(), errors: {} },
          uses: { names: NameLookup },
          run: ({ uses, ok }) => ok(uses.names.name()),
          examples: [{ name: "answers", input: {}, given: { names: { name: "x" } }, expect: { output: "x" } }],
        });
      `,
    });
  }

  async function askForName(
    contextsDir: string,
    adapters: Parameters<typeof loadAdapters>[1],
  ): Promise<unknown> {
    const handle = await createRequestHandler(
      app({ contexts: pathToFileURL(contextsDir), adapters }),
    );
    const { body } = await handle({
      method: "GET",
      target: "/rpc/people.getName",
      headers: {},
      body: new Uint8Array(),
    });
    return JSON.parse(String(body));
  }

  function createContexts(files: Readonly<Record<string, string>>): string {
    const contextsDir = mkdtempSync(join(tmpdir(), "fuchsia-adapters-"));
    tempDirs.push(contextsDir);
    for (const [path, content] of Object.entries(files)) {
      const target = join(contextsDir, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return contextsDir;
  }
});
