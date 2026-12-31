import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { ImportAliases } from "fuchsiajs/internal";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject } from "../../index";

const CORE_ENTRY = resolve(__dirname, "../../../../core/src/index.ts");

const SCHEMAS = `
  import { t } from "fuchsiajs";
  export const findSchema = {
    input: t.object({ id: t.string() }),
    output: t.object({ name: t.string() }),
    errors: {},
  };
`;
const INDEX = `
  import { contract } from "fuchsiajs";
  import { findSchema } from "./schemas";
  export const Accounts = contract("accounts", { methods: { find: findSchema } });
`;
const QUERY = `
  import { query } from "fuchsiajs";
  import { findSchema } from "../schemas";
  export const findAccount = query({
    schema: findSchema,
    access: "internal",
    uses: {},
    run: ({ ok }) => ok({ name: "Ada" }),
    examples: [{ name: "finds", input: { id: "1" }, expect: { output: { name: "Ada" } } }],
  });
`;
const PORT = `
  import { readPort } from "fuchsiajs";
  export const NameLookup = readPort<{ nameOf(id: string): Promise<string> }>("NameLookup");
`;
const ADAPTER = `
  import { adapter } from "fuchsiajs";
  import { Accounts } from "@/accounts";
  import { NameLookup } from "../ports/name-lookup";
  export const names = adapter(
    NameLookup,
    { uses: { accounts: Accounts.pick("find") } },
    ({ uses }) => ({ nameOf: async (id) => (await uses.accounts.find({ id })).name }),
  );
`;
const PROJECT = {
  "accounts/schemas.ts": SCHEMAS,
  "accounts/index.ts": INDEX,
  "accounts/operations/find-account.op.ts": QUERY,
  "tickets/ports/name-lookup.ts": PORT,
  "tickets/adapters/names.ts": ADAPTER,
};

describe("contracts", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("allows an adapter to call the contract of another context", () => {
    expect(check(PROJECT)).toEqual([]);
  });

  it("allows a subscriber to react to an event of a contract", () => {
    const diagnostics = check({
      ...PROJECT,
      "accounts/events.ts":
        'import { event, t } from "fuchsiajs";\nexport const AccountClosed = event("AccountClosed", t.object({ id: t.string() }));\n',
      "accounts/index.ts": INDEX.replace("{ methods", "{ events: { AccountClosed }, methods").replace(
        'from "./schemas";',
        'from "./schemas";\nimport { AccountClosed } from "./events";',
      ),
      "tickets/subscribers/close-tickets.subscriber.ts": `
        import { subscriber } from "fuchsiajs";
        import { Accounts } from "@/accounts";
        export const closeTickets = subscriber({
          on: Accounts.events.AccountClosed,
          uses: {},
          run({ event }) { void event.payload.id; },
        });
      `,
    });

    expect(diagnostics).toEqual([]);
  });

  it.each([
    ["an operation", "tickets/operations/open.op.ts", "@/accounts"],
    ["the domain", "tickets/domain/ticket.ts", "@/accounts"],
    ["a port", "tickets/ports/accounts.ts", "@/accounts"],
  ])("rejects the contract of another context in %s", (_name, path, specifier) => {
    const diagnostics = check({ ...PROJECT, [path]: `import type { Accounts } from "${specifier}";` });

    expect(diagnostics).toContainEqual(expect.stringContaining("context-boundary: Cross-context import"));
  });

  it.each(["schemas", "operations/find-account.op"])(
    "rejects %s of another context in an adapter",
    (target) => {
      const diagnostics = check({
        ...PROJECT,
        "tickets/adapters/other.ts": `import "@/accounts/${target}";`,
      });

      expect(diagnostics).toEqual([
        expect.stringContaining("only adapters, subscribers, and sagas may import another context, and only its index.ts"),
      ]);
    },
  );

  it("warns about an event from the events.ts of another context until 1.0.0", () => {
    const files = {
      "accounts/events.ts":
        'import { event, t } from "fuchsiajs";\nexport const Closed = event("Closed", t.object({ id: t.string() }));\n',
      "tickets/subscribers/close-tickets.subscriber.ts": `
        import { subscriber } from "fuchsiajs";
        import { Closed } from "@/accounts/events";
        export const closeTickets = subscriber({ on: Closed, uses: {}, run() {} });
      `,
    };

    const diagnostics = checkProject(createProject(files));

    expect(diagnostics).toEqual([
      expect.objectContaining({
        rule: "context-boundary",
        message: 'Import events of "accounts" from "@/accounts", not from its events.ts.',
        failsFrom: "1.0.0",
      }),
    ]);
  });

  it("rejects an .adapter.ts file without an adapter, which the app would not start with", () => {
    const { "tickets/adapters/names.ts": names, ...project } = PROJECT;
    const diagnostics = check({
      ...project,
      "tickets/adapters/names.adapter.ts": names,
      "tickets/adapters/rows.adapter.ts": "export const toRow = (name: string) => ({ name });",
    });

    expect(diagnostics).toEqual([
      "context-layout: A file named <name>.adapter.ts must export at least one adapter().",
    ]);
  });

  it("rejects an adapter that reaches another context through files outside the contexts", () => {
    const diagnostics = check({
      ...PROJECT,
      "../bridge.ts": 'export * from "./lib/accounts";',
      "../lib/accounts.ts": 'export * from "../contexts/accounts/operations/find-account.op";',
      "tickets/adapters/other.ts": 'import "~/bridge";',
    });

    expect(diagnostics).toEqual([
      'context-boundary: Context "tickets" reaches context "accounts" through src/bridge.ts → src/lib/accounts.ts → src/contexts/accounts/operations/find-account.op.ts.',
    ]);
  });

  it("allows shared files that use the context of the adapter", () => {
    const diagnostics = check({
      ...PROJECT,
      "../database.ts": 'export * from "./contexts/tickets/ports/name-lookup";',
      "tickets/adapters/other.ts": 'import "~/database";',
    });

    expect(diagnostics).toEqual([]);
  });

  it("rejects an operation that imports the index.ts of its own context", () => {
    const diagnostics = check({
      ...PROJECT,
      "accounts/operations/find-account.op.ts": `${QUERY}\nimport "../index";`,
    });

    expect(diagnostics).toEqual([
      expect.stringContaining('Layer "operations" in context "accounts" cannot import from "index"'),
    ]);
  });

  it("rejects the domain in the schemas that other contexts see", () => {
    const diagnostics = check({
      ...PROJECT,
      "accounts/domain/account.ts": "export {};",
      "accounts/schemas.ts": `${SCHEMAS}\nimport "./domain/account";`,
    });

    expect(diagnostics).toEqual([
      expect.stringContaining('Layer "schemas" in context "accounts" cannot import from "domain"'),
    ]);
  });

  it("rejects I/O and packages in index.ts and schemas.ts", () => {
    const diagnostics = check({
      ...PROJECT,
      "accounts/schemas.ts": `${SCHEMAS}\nvoid fetch("https://example.com");`,
      "accounts/index.ts": `${INDEX}\nimport "node:fs";`,
    });

    expect(diagnostics.sort()).toEqual([
      'no-domain-io: index.ts must not import "node:fs".',
      "no-domain-io: schemas.ts must not use fetch.",
    ]);
  });

  it.each([
    ["another export", `${INDEX}\nexport const other = 1;`],
    ["another name", INDEX.replace('contract("accounts"', 'contract("people"')],
    ["another variable", INDEX.replace("const Accounts", "const People")],
    ["methods from a variable", INDEX.replace("{ find: findSchema }", "methods").replace("export", "const methods = { find: findSchema };\nexport")],
    ["a spread", INDEX.replace("{ find: findSchema }", "{ ...{ find: findSchema } }")],
    ["something else", "export const Accounts = {};"],
  ])("rejects an index.ts with %s", (_name, index) => {
    const diagnostics = check({ "accounts/index.ts": index, "accounts/schemas.ts": SCHEMAS });

    expect(diagnostics).toContain(
      'context-layout: This file must export only "Accounts", defined with contract("accounts", { ... }).',
    );
  });

  it.each([
    [
      "a schema that no query has",
      QUERY.replace("schema: findSchema", "schema: { ...findSchema }").replace('"internal"', '"public"'),
      'No query in this context has the schema of "find".',
    ],
    [
      "a command",
      QUERY.replaceAll("query", "command").replace('"internal"', '"public"'),
      '"find" is a command, and a contract offers only queries.',
    ],
    [
      "a query that needs an actor",
      QUERY.replace('"internal"', "roles.any(\"staff\")").replace(
        "import { findSchema }",
        'import { roles } from "~/access/roles";\nimport { findSchema }',
      ),
      'The query for "find" needs an actor, and calls between contexts have none.',
    ],
  ])("rejects a method for %s", (_name, query, message) => {
    const diagnostics = check({ ...PROJECT, "accounts/operations/find-account.op.ts": query });

    expect(diagnostics).toEqual([`context-contract: ${message}`]);
  });

  it("rejects two queries for one method", () => {
    const diagnostics = check({
      ...PROJECT,
      "accounts/operations/get-account.op.ts": QUERY.replace("findAccount", "getAccount"),
    });

    expect(diagnostics).toEqual([
      'context-contract: 2 operations have the schema of "find", so it is not clear which one answers.',
    ]);
  });

  it("rejects an internal query that no contract offers", () => {
    const diagnostics = check({
      "accounts/schemas.ts": SCHEMAS,
      "accounts/operations/find-account.op.ts": QUERY,
    });

    expect(diagnostics).toEqual([
      'context-contract: Only other contexts can call a query with access: "internal", but no contract() offers its schema.',
    ]);
  });

  it("rejects contexts that call each other in a loop", () => {
    const swap = (source: string) =>
      source.replaceAll("Accounts", "Tickets").replaceAll("accounts", "tickets");
    const diagnostics = check({
      ...PROJECT,
      "tickets/schemas.ts": SCHEMAS,
      "tickets/index.ts": swap(INDEX),
      "tickets/operations/find-account.op.ts": QUERY,
      "accounts/ports/name-lookup.ts": PORT,
      "accounts/adapters/names.ts": swap(ADAPTER),
    });

    expect(diagnostics.sort()).toEqual([
      "context-contract: Contexts call each other in a loop: accounts → tickets → accounts.",
      "context-contract: Contexts call each other in a loop: tickets → accounts → tickets.",
    ]);
  });

  /** Checks files in `src/contexts/`, and returns each problem as `<rule>: <message>`. */
  function check(files: Readonly<Record<string, string>>): string[] {
    return checkProject(createProject(files)).map(({ rule, message }) => `${rule}: ${message}`);
  }

  function createProject(files: Readonly<Record<string, string>>): string {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-context-contracts-"));
    tempDirs.push(projectDir);
    const compilerOptions = {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      noUncheckedSideEffectImports: false,
      skipLibCheck: true,
      types: [],
      lib: ["ES2023", "DOM"],
      paths: { fuchsiajs: [CORE_ENTRY], ...ImportAliases.tsconfigPaths },
    };
    const project = {
      "tsconfig.json": JSON.stringify({ compilerOptions, include: ["src"] }),
      "src/access/roles.ts":
        'import { defineRoles } from "fuchsiajs";\nexport const roles = defineRoles("staff");\n',
      ...Object.fromEntries(
        Object.entries(files).map(([path, content]) => [`src/contexts/${path}`, content]),
      ),
    };
    for (const [path, content] of Object.entries(project)) {
      const target = join(projectDir, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return projectDir;
  }
});
