import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, type Diagnostic } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");
const DOMAIN_FILE = "src/contexts/ordering/domain/order.ts";
const OPERATION_FILE = "src/contexts/ordering/operations/show.op.ts";

describe("what the rules apply to", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    [
      "query() of a database helper in an adapter",
      "src/contexts/ordering/adapters/orders.ts",
      'const query = async (sql: string, values: string[]) => [sql, values];\nexport const load = (id: string) => query("SELECT $1", [id]);\n',
    ],
    [
      "query({ ... }) outside contexts",
      "src/database/client.ts",
      'const query = async (options: { text: string }) => options;\nexport const load = () => query({ text: "SELECT 1" });\n',
    ],
    [
      "page() in domain/",
      DOMAIN_FILE,
      "const page = (ids: string[], size: number) => ids.slice(0, size);\nexport const first = page([], 1);\n",
    ],
  ])("ignores a function that shares its name with a definition: %s", (_name, path, source) => {
    const diagnostics = check({ [path]: source });

    expect(diagnostics).toEqual([]);
  });

  it("checks a guard that is imported under another name", () => {
    const diagnostics = check({
      "src/contexts/ordering/access/owner.ts": `
        import { guard as allow, t } from "fuchsiajs";
        const parts = { access: "public" as const };
        export const owner = allow({ ...parts, input: t.object({}), uses: {}, check: () => ({}) });
      `,
    });

    expect(diagnostics.map(({ message }) => message)).toEqual([
      "guard() must receive an object literal that lists every property.",
    ]);
  });

  it("rejects an operation whose command() is a wrapper", () => {
    const diagnostics = check({
      "src/contexts/ordering/access/define.ts": `
        import * as framework from "fuchsiajs";
        const { command: define } = framework;
        export const command = ((config: Parameters<typeof define>[0]) =>
          define.call(null, config)) as unknown as typeof define;
      `,
      [OPERATION_FILE]: operationSource("return ok({ part: input.part });").replace(
        'import { command, t } from "fuchsiajs";',
        'import { t } from "fuchsiajs";\nimport { command } from "../access/define";',
      ),
    });

    expect(diagnostics.map(({ message }) => message)).toEqual([
      'command() must be called as imported from "fuchsiajs", not through a variable or a wrapper.',
    ]);
  });

  it.each([
    ["const Clock = Date;\nexport const now = () => new Clock();", "Date as a value"],
    ["const { now } = Date;\nexport const today = () => now();", "Date.now"],
    ['export const now = () => Date["now"]();', "Date.now"],
    ["export class Clock extends Date {}", "Date as a value"],
    ["const Numbers = Math;\nexport const roll = () => Numbers.random();", "Math as a value"],
    ["const scope = globalThis;\nexport const now = () => scope.Date.now();", "globalThis"],
    ["export const send = () => (globalThis as any).fetch('/');", "fetch"],
    ['export const send = () => globalThis["fetch"]("/");', "fetch"],
    ["const { fetch: send } = globalThis;\nexport const ping = () => send('/');", "fetch"],
    ["export const tools = { fetch };", "fetch"],
  ])("finds an impure global behind another name: %s", (source, name) => {
    const diagnostics = check({ [DOMAIN_FILE]: source });

    expect(diagnostics.map(({ message }) => message)).toEqual([`Domain modules must not use ${name}.`]);
  });

  it("finds fetch() behind another name in an operation file", () => {
    const send = 'const send = globalThis["fetch"];\n';
    const diagnostics = check({
      [OPERATION_FILE]: send + operationSource("return ok({ part: input.part });"),
    });

    expect(diagnostics.map(({ rule }) => rule)).toEqual(["adapter-io"]);
  });

  it.each([
    "export const score = ({ performance: value }: { performance: number }) => value;",
    "export const read = (review: { performance: number }) => { const { performance } = review; return { performance }; };",
    "export const isDate = (value: unknown) => value instanceof Date;",
    "const { max } = Math;\nexport const largest = max(1, 2);",
    "export const parse = (text: string) => [Date.parse(text), new Date(text)];",
    "export interface Moment extends Date { label: string }\nexport type DateType = typeof Date;",
    "export const copy = (ids: string[]) => globalThis.structuredClone(ids);",
  ])("allows pure code that mentions a global or its name: %s", (source) => {
    const diagnostics = check({ [DOMAIN_FILE]: source });

    expect(diagnostics).toEqual([]);
  });

  it.each([
    "const caller = actor;\nreturn ok({ part: caller?.role ?? '' });",
    "const { role } = actor!;\nreturn ok({ part: role });",
  ])("finds the role of the caller behind another name: %s", (body) => {
    const diagnostics = check({ [OPERATION_FILE]: operationSource(body) });

    expect(diagnostics.map(({ rule }) => rule)).toEqual(["operation-rules"]);
  });

  it("allows the role of an actor that is not the caller", () => {
    const body = "const film = { actor: { role: input.part } };\nreturn ok({ part: film.actor.role });";
    const diagnostics = check({ [OPERATION_FILE]: operationSource(body) });

    expect(diagnostics).toEqual([]);
  });

  it("rejects a guard that returns success through a variable named fail", () => {
    const body = `const fail = { early: ok };
      if (input.part === "") return fail.early({ part: "none" });
      return ok({ part: input.part });`;
    const diagnostics = check({
      [OPERATION_FILE]: operationSource(body).replace("ok, fail }", "ok }"),
    });

    expect(diagnostics.map(({ rule }) => rule)).toEqual(["thin-run"]);
  });

  it("allows a failure guard that uses fail under another name", () => {
    const body = `if (input.part === "") return reject.noPart();
      return ok({ part: input.part });`;
    const diagnostics = check({
      [OPERATION_FILE]: operationSource(body).replace("ok, fail }", "ok, fail: reject }"),
    });

    expect(diagnostics).toEqual([]);
  });

  function operationSource(body: string): string {
    return `import { command, t } from "fuchsiajs";
      export const show = command({
        access: "public",
        schema: {
          input: t.object({ part: t.string() }),
          output: t.object({ part: t.string() }),
          errors: { noPart: t.void() },
        },
        uses: {},
        run({ input, actor, ok, fail }) {
          ${body}
        },
        examples: [{ name: "shows", input: { part: "a" }, expect: { output: { part: "a" } } }],
      });
    `;
  }

  function check(files: Readonly<Record<string, string>>): Diagnostic[] {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-rule-targets-"));
    tempDirs.push(projectDir);
    mkdirSync(join(projectDir, "src/contexts"), { recursive: true });
    const compilerOptions = {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      skipLibCheck: true,
      paths: { fuchsiajs: [CORE_ENTRY] },
    };
    const tsconfig = JSON.stringify({ compilerOptions, include: ["src"] });
    for (const [path, content] of Object.entries({ "tsconfig.json": tsconfig, ...files })) {
      const target = join(projectDir, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return checkProject(projectDir);
  }
});
