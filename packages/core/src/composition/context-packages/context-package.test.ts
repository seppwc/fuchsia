import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  adapter,
  app,
  contextPackage,
  contract,
  createRequestHandler,
  page,
  query,
  readPort,
  t,
  type HttpRequest,
} from "../../index";

const Rates = readPort<{ rateOf(currency: string): Promise<number> }>("Rates");
const Settings = readPort<{ currency(): string; path(): string }>("Settings");
const Greeter = readPort<{ greet(): Promise<string> }>("Greeter");

const priceSchema = {
  input: t.object({ amount: t.number() }),
  output: t.object({ price: t.number(), currency: t.string(), path: t.string() }),
  errors: {},
};
const Billing = contract("billing", { methods: { price: priceSchema } });

const getPrice = query({
  schema: priceSchema,
  access: "public",
  uses: { rates: Rates, settings: Settings },
  async run({ input, uses, ok }) {
    const currency = await uses.settings.currency();
    const rate = await uses.rates.rateOf(currency);
    return ok({ price: input.amount * rate, currency, path: await uses.settings.path() });
  },
  examples: [{ name: "rejects text", input: {} as never, expect: { error: "invalidInput" } }],
});

const summary = page({
  access: "public",
  input: t.object({}),
  data: t.object({}),
  errors: {},
  uses: {},
  load: ({ ok }) => ok({}),
  template: "./summary.html",
  examples: [{ name: "shows the title", input: {}, expect: { contains: "Billing" } }],
});

const rates = adapter(Rates, { rateOf: async () => 2 });

describe("contextPackage", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("serves the context under the name that the app gives it, with its options and adapters", async () => {
    const billing = createBilling();
    const handle = await createRequestHandler(
      app({
        contexts: {},
        packages: [
          billing({ name: "customerBilling", options: { currency: "EUR" }, adapters: { rates } }),
        ],
      }),
    );

    const response = await handle(get("/rpc/customerBilling.getPrice?amount=5"));

    expect(JSON.parse(String(response.body))).toEqual({
      ok: true,
      data: { price: 10, currency: "EUR", path: "/rpc/customerBilling.getPrice" },
    });
  });

  it("serves the pages of the context under the name in kebab-case", async () => {
    const billing = createBilling();
    const handle = await createRequestHandler(
      app({
        contexts: {},
        packages: [
          billing({ name: "customerBilling", options: { currency: "EUR" }, adapters: { rates } }),
        ],
      }),
    );

    const response = await handle(get("/customer-billing/summary"));

    expect([response.status, response.body]).toEqual([200, "<p>Billing</p>"]);
  });

  it("gives definitions that are already loaded the name that the app chose", async () => {
    const definitions = {
      operations: { "billing.getPrice": getPrice },
      pages: {},
      subscribers: {},
      sagas: {},
    };
    const billing = contextPackage(Billing, {
      context: definitions,
      requires: { rates: Rates, settings: Settings },
    });
    const settings = adapter(Settings, { currency: () => "EUR", path: () => "/" });
    const handle = await createRequestHandler(
      app({
        contexts: {},
        packages: [billing({ name: "invoices", adapters: { rates, settings } })],
      }),
    );

    const response = await handle(get("/rpc/invoices.getPrice?amount=5"));

    expect(response.status).toBe(200);
  });

  it("lets a context of the app call the contract of a package that it renamed", async () => {
    const billing = createBilling();
    const greeterFromBilling = adapter(
      Greeter,
      { uses: { billing: Billing.pick("price") } },
      ({ uses }) => ({
        greet: async () => (await uses.billing.price({ amount: 1 })).currency,
      }),
    );
    const greet = query({
      access: "public",
      schema: { input: t.object({}), output: t.string(), errors: {} },
      uses: { greeter: Greeter },
      run: async ({ uses, ok }) => ok(await uses.greeter.greet()),
      examples: [
        { name: "greets", input: {}, given: { greeter: { greet: "Hi" } }, expect: { output: "Hi" } },
      ],
    });
    const handle = await createRequestHandler(
      app({
        contexts: { operations: { "greeting.greet": greet } },
        adapters: [greeterFromBilling],
        packages: [billing({ name: "invoices", options: { currency: "EUR" }, adapters: { rates } })],
      }),
    );

    const response = await handle(get("/rpc/greeting.greet"));

    expect(response.body).toBe('{"ok":true,"data":"EUR"}');
  });

  it.each([
    [{ name: "customer-billing" }, "requires a name in camelCase"],
    [{ name: undefined }, "requires a name in camelCase"],
    [{ options: { currency: 1 } }, "got invalid options: currency:"],
    [{ adapters: {} }, 'requires adapters.rates, an adapter() for its port "Rates"'],
    [
      { adapters: { rates: adapter(Greeter, { greet: async () => "" }) } },
      'requires adapters.rates, an adapter() for its port "Rates"',
    ],
    [{ adapters: { rates, mail: rates } }, "does not require adapters.mail"],
  ])("rejects the settings %j", (changed, message) => {
    const billing = createBilling();
    const settings = {
      name: "billing",
      options: { currency: "EUR" },
      adapters: { rates },
      ...changed,
    };

    expect(() => billing(settings as never)).toThrow(`Context package "billing" ${message}`);
  });

  it.each([
    [["billing", "billing"], 'Two context packages have the name "billing"'],
    [["billing", "invoices"], 'can use context package "billing" only once'],
    [["greeting"], 'The app already has a context "greeting"'],
  ])("does not start with packages named %j", async (names, message) => {
    const billing = createBilling();
    const packages = names.map((name) =>
      billing({ name, options: { currency: "EUR" }, adapters: { rates } }),
    );
    const greeting = contract("greeting", {});

    const starting = createRequestHandler(
      app({ contexts: { contracts: { greeting } }, packages }),
    );

    await expect(starting).rejects.toThrow(message);
  });

  it("needs no options or adapters when the package has none", () => {
    const Greeting = contract("greeting", {});
    const greeting = contextPackage(Greeting, { context: new URL("file:///greeting/") });

    const packaged = greeting({ name: "welcome" });

    expect([packaged.name, packaged.adapters]).toEqual(["welcome", []]);
  });

  it("makes missing settings a type error", () => {
    const billing = createBilling();

    // @ts-expect-error The name is required.
    expect(() => billing({ options: { currency: "EUR" }, adapters: { rates } })).toThrow();
    // @ts-expect-error The adapter for "rates" is required.
    expect(() => billing({ name: "a", options: { currency: "EUR" }, adapters: {} })).toThrow();
    // @ts-expect-error The options are required.
    expect(() => billing({ name: "a", adapters: { rates } })).toThrow();
  });

  /** The definitions are in this file, so that the test and the package have the same ports. */
  function createBilling() {
    const contextDir = mkdtempSync(join(tmpdir(), "fuchsia-package-"));
    tempDirs.push(contextDir);
    (globalThis as { packagedDefinitions?: unknown }).packagedDefinitions = { getPrice, summary };
    const files = {
      "index.mjs": "export const Billing = {};",
      "package.mjs": "",
      "operations/get-price.op.mjs": "export const getPrice = globalThis.packagedDefinitions.getPrice;",
      "pages/summary.html": "<p>Billing</p>",
      "pages/summary.page.mjs": "export const summary = globalThis.packagedDefinitions.summary;",
    };
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(contextDir, path)), { recursive: true });
      writeFileSync(join(contextDir, path), content);
    }
    return contextPackage(Billing, {
      context: pathToFileURL(`${contextDir}/`),
      options: t.object({ currency: t.string() }),
      requires: { rates: Rates },
      adapters: ({ name, options }) => [
        adapter(Settings, {
          currency: () => options.currency,
          path: () => `/rpc/${name}.getPrice`,
        }),
      ],
    });
  }

  function get(target: string): HttpRequest {
    return { method: "GET", target, headers: {}, body: Buffer.alloc(0) };
  }
});
