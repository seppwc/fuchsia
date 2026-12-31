import { afterEach, describe, expect, expectTypeOf, it } from "vitest";
import {
  adapter,
  app,
  command,
  createRequestHandler,
  event,
  contract,
  query,
  readPort,
  runExamples,
  t,
  type AdapterContext,
  type OperationDefinition,
} from "../../index";
import { connectContracts, loadContexts, OperationExecutor } from "../../runtime/index";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const CONTEXT: AdapterContext = {
  tx: "the transaction",
  requestId: "req_1",
  signal: new AbortController().signal,
};

const findSchema = {
  input: t.object({ accountId: t.string() }),
  output: t.nullable(t.object({ id: t.string(), displayName: t.string() })),
  errors: {},
};
const Accounts = contract("accounts", { methods: { find: findSchema } });

const AccountLookup = readPort<{ nameOf(id: string): Promise<string | null> }>("AccountLookup");
const NameLookup = readPort<{ nameOf(id: string): Promise<string> }>("NameLookup");

const findAccount = query({
  schema: findSchema,
  access: "internal",
  uses: { accountLookup: AccountLookup },
  async run({ input, uses, ok }) {
    const name = await uses.accountLookup.nameOf(input.accountId);
    return ok(name === null ? null : { id: input.accountId, displayName: name });
  },
  examples: [
    {
      name: "finds an account",
      input: { accountId: "ada" },
      given: { accountLookup: { nameOf: "Ada" } },
      expect: { output: { id: "ada", displayName: "Ada" } },
    },
  ],
});

const accountNames = adapter(
  NameLookup,
  { uses: { accounts: Accounts.pick("find") } },
  ({ uses }) => ({
    async nameOf(id) {
      const account = await uses.accounts.find({ accountId: id });
      return account?.displayName ?? "Someone";
    },
  }),
);

const greet = query({
  schema: {
    input: t.object({ id: t.string() }),
    output: t.object({ name: t.string() }),
    errors: {},
  },
  access: "public",
  uses: { names: NameLookup },
  run: async ({ input, uses, ok }) => ok({ name: await uses.names.nameOf(input.id) }),
  examples: [
    {
      name: "greets",
      input: { id: "ada" },
      given: { names: { nameOf: "Ada" } },
      expect: { output: { name: "Ada" } },
    },
  ],
});

describe("contract", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lets an adapter call the query of another context", async () => {
    const accounts = adapter(AccountLookup, { nameOf: async () => "Ada" });

    const outcome = await callGreet([accountNames, accounts]);

    expect(outcome).toEqual({ ok: true, data: { name: "Ada" } });
  });

  it("types the input and the output of a method", () => {
    const { implement } = accountNames;

    type Find = Parameters<typeof implement>[0]["uses"]["accounts"]["find"];
    expectTypeOf<Find>().toEqualTypeOf<
      (input: { accountId: string }) => Promise<{ id: string; displayName: string } | null>
    >();
  });

  it("can be tested without the other context", async () => {
    const names = accountNames.implement({
      ...CONTEXT,
      uses: { accounts: { find: async () => null } },
    });

    expect(await names.nameOf("gone")).toBe("Someone");
  });

  it("passes on the request, but not the transaction", async () => {
    const seen: AdapterContext[] = [];
    const accounts = adapter(AccountLookup, (context) => {
      seen.push(context);
      return { nameOf: async () => "Ada" };
    });
    const [names] = connect([accountNames, accounts]);

    await (names!.implement(CONTEXT) as { nameOf(id: string): Promise<string> }).nameOf("ada");

    expect(seen).toEqual([
      expect.objectContaining({ requestId: "req_1", signal: CONTEXT.signal, tx: undefined }),
    ]);
  });

  it("returns a result for a method that declares errors", async () => {
    const closedSchema = {
      input: t.object({ id: t.string() }),
      output: t.string(),
      errors: { closed: t.object({ since: t.int() }) },
    };
    const Closable = contract("accounts", { methods: { find: closedSchema } });
    const find = query({
      schema: closedSchema,
      access: "internal",
      uses: {},
      run: ({ input, ok, fail }) =>
        input.id === "ada" ? ok("Ada") : fail.closed({ since: 2020 }),
      examples: [{ name: "finds", input: { id: "ada" }, expect: { output: "Ada" } }],
    });
    const names = adapter(
      NameLookup,
      { uses: { accounts: Closable.pick("find") } },
      ({ uses }) => ({
        async nameOf(id) {
          const found = await uses.accounts.find({ id });
          return found.ok ? found.value : `${found.error} since ${found.data.since}`;
        },
      }),
    );
    const contexts = {
      operations: { "accounts.find": find },
      contracts: { accounts: Closable },
    };
    const [connected] = connectContracts([names], contexts);
    const bound = connected!.implement(CONTEXT) as { nameOf(id: string): Promise<string> };

    expect(await bound.nameOf("ada")).toBe("Ada");
    expect(await bound.nameOf("eve")).toBe("closed since 2020");
  });

  it("fails the caller if the query throws, with one report of the original error", async () => {
    const accounts = adapter(AccountLookup, {
      nameOf: () => Promise.reject(new Error("the database is down")),
    });
    const reported: unknown[] = [];

    const outcome = await callGreet([accountNames, accounts], (error) => reported.push(error));

    expect(outcome).toEqual({ ok: false, error: "internal" });
    expect(reported).toEqual([new Error("the database is down")]);
  });

  it("rejects an input that does not match the schema", async () => {
    const names = adapter(NameLookup, { uses: { accounts: Accounts.pick("find") } }, ({ uses }) => ({
      nameOf: async (id) => String(await uses.accounts.find({ account: id } as never)),
    }));
    const accounts = adapter(AccountLookup, { nameOf: async () => "Ada" });
    const [connected] = connect([names, accounts]);

    const bound = connected!.implement(CONTEXT) as { nameOf(id: string): Promise<string> };

    await expect(bound.nameOf("ada")).rejects.toThrow('Invalid input for "accounts.find"');
  });

  it("tells the activity hooks about the query", async () => {
    const accounts = adapter(AccountLookup, { nameOf: async () => "Ada" });
    const activities: string[] = [];
    const [names] = connectContracts([accountNames, accounts], CONTEXTS, {
      onActivity: ({ name, requestId, outcome }) => {
        activities.push(`${name} ${requestId} ${outcome}`);
      },
    });

    await (names!.implement(CONTEXT) as { nameOf(id: string): Promise<string> }).nameOf("ada");

    expect(activities).toEqual(["accounts.findAccount req_1 ok"]);
  });

  it("does not serve an internal query, and leaves it out of the OpenAPI document", async () => {
    const handle = await createRequestHandler(
      app({
        contexts: { operations: { ...CONTEXTS.operations, "tickets.greet": greet }, contracts: CONTEXTS.contracts },
        adapters: [accountNames, adapter(AccountLookup, { nameOf: async () => "Ada" })],
        openapi: { access: "public", name: "shop", version: "1" },
      }),
    );
    const get = async (target: string) => {
      const response = await handle({ method: "GET", target, headers: {}, body: [] as never });
      return { status: response.status, body: JSON.parse(String(response.body)) as unknown };
    };

    expect(await get("/rpc/tickets.greet?id=ada")).toEqual({
      status: 200,
      body: { ok: true, data: { name: "Ada" } },
    });
    expect((await get("/rpc/accounts.findAccount?accountId=ada")).status).toBe(404);
    expect(Object.keys(((await get("/openapi.json")).body as { paths: object }).paths)).toEqual([
      "/rpc/tickets.greet",
    ]);
  });

  it("does not run an internal query in an executor", async () => {
    const executor = new OperationExecutor({
      operations: CONTEXTS.operations,
      adapters: [adapter(AccountLookup, { nameOf: async () => "Ada" })],
    });

    const outcome = await executor.execute({
      name: "accounts.findAccount",
      input: { accountId: "ada" },
    });

    expect(outcome).toEqual({ ok: false, error: "notFound" });
  });

  it("runs the examples of an internal query", async () => {
    const { passed, failures } = await runExamples(CONTEXTS.operations);

    expect({ passed, failures }).toEqual({ passed: 1, failures: [] });
  });

  it("asks for connectContracts() where adapters were not connected", () => {
    expect(() => new OperationExecutor({ operations: {}, adapters: [accountNames] })).toThrow(
      'The adapter for port "NameLookup" calls another context. Pass the adapters through connectContracts() first.',
    );
  });

  it.each<[string, Record<string, OperationDefinition>, string]>([
    ["no query", {}, "has no query in its context with that schema"],
    [
      "a query with a copy of the schema",
      { "accounts.find": { ...findAccount, schema: { ...findSchema } } as OperationDefinition },
      "has no query in its context with that schema",
    ],
    [
      "a query of another context",
      { "tickets.find": findAccount as OperationDefinition },
      "has no query in its context with that schema",
    ],
    [
      "two queries",
      {
        "accounts.a": findAccount as OperationDefinition,
        "accounts.b": findAccount as OperationDefinition,
      },
      'found "accounts.a" and "accounts.b"',
    ],
    [
      "a query that needs a role",
      {
        "accounts.find": {
          ...findAccount,
          access: { kind: "roles", roles: ["staff"], includes: () => true },
        } as OperationDefinition,
      },
      'its access must be "internal" or "public"',
    ],
    [
      "a command",
      { "accounts.find": { ...findAccount, kind: "command" } as OperationDefinition },
      'cannot be the command "accounts.find"',
    ],
  ])("refuses a method that has %s", (_name, operations, message) => {
    expect(() => connectContracts([], { operations, contracts: { accounts: Accounts } })).toThrow(
      message,
    );
  });

  it("refuses an internal query that no contract offers", () => {
    expect(() => connectContracts([], { operations: CONTEXTS.operations, contracts: {} })).toThrow(
      'Query "accounts.findAccount" has access: "internal", but no contract offers its schema.',
    );
  });

  it("refuses an adapter that calls a contract the app does not have", () => {
    expect(() => connectContracts([accountNames], { operations: {}, contracts: {} })).toThrow(
      'The adapter for port "NameLookup" calls "accounts.find", but the app has no such contract method.',
    );
  });

  it("refuses queries that call each other in a loop", () => {
    const loop = adapter(AccountLookup, { uses: { accounts: Accounts.pick("find") } }, ({ uses }) => ({
      nameOf: async (id) => (await uses.accounts.find({ accountId: id }))?.displayName ?? null,
    }));

    expect(() => connect([loop])).toThrow(
      "Contexts call each other in a loop: accounts.findAccount → accounts.findAccount.",
    );
  });

  it("allows only queries to be internal", () => {
    const config = { access: "internal", schema: findSchema, uses: {}, run: () => undefined };

    expect(() => command(config as never)).toThrow("command() requires access to be");
  });

  it("offers events, and refuses anything else as one", () => {
    const AccountClosed = event("AccountClosed", t.object({ id: t.string() }));

    expect(contract("accounts", { events: { AccountClosed } }).events.AccountClosed).toBe(
      AccountClosed,
    );
    expect(() => contract("accounts", { events: { AccountClosed: {} as never } })).toThrow(
      "events.AccountClosed must be defined with event()",
    );
  });

  it("refuses to pick nothing, or a method that does not exist", () => {
    expect(() => Accounts.pick()).toThrow("requires at least one method name");
    expect(() => Accounts.pick("close" as never)).toThrow('Contract "accounts" has no method "close"');
  });

  it("loads the contract of each context from its index.ts", async () => {
    const contextsDir = createContext("order-history", "orderHistory");

    const { contracts } = await loadContexts(contextsDir);

    expect(Object.entries(contracts).map(([name, { methods }]) => [name, Object.keys(methods)])).toEqual(
      [["orderHistory", ["find"]]],
    );
  });

  it("refuses a contract that is not named after its context", async () => {
    const contextsDir = createContext("order-history", "orders");

    await expect(loadContexts(contextsDir)).rejects.toThrow('must be named "orderHistory"');
  });

  const CONTEXTS = {
    operations: { "accounts.findAccount": findAccount as OperationDefinition },
    contracts: { accounts: Accounts },
  };

  function connect(adapters: Parameters<typeof connectContracts>[0]) {
    return connectContracts(adapters, CONTEXTS);
  }

  function callGreet(
    adapters: Parameters<typeof connectContracts>[0],
    onError?: (error: unknown) => void,
  ) {
    const executor = new OperationExecutor({
      operations: { "tickets.greet": greet },
      adapters: connect(adapters),
      onError,
    });
    return executor.execute({ name: "tickets.greet", input: { id: "ada" } });
  }

  function createContext(folder: string, contractName: string): string {
    const contextsDir = mkdtempSync(join(tmpdir(), "fuchsia-contracts-"));
    tempDirs.push(contextsDir);
    const core = resolve(__dirname, "../../index.ts");
    const files = {
      "schemas.ts": `import { t } from ${JSON.stringify(core)};
        export const findSchema = { input: t.object({}), output: t.string(), errors: {} };`,
      "index.ts": `import { contract } from ${JSON.stringify(core)};
        import { findSchema } from "./schemas.ts";
        export const OrderHistory = contract("${contractName}", { methods: { find: findSchema } });`,
    };
    for (const [path, content] of Object.entries(files)) {
      const target = join(contextsDir, folder, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return contextsDir;
  }
});
