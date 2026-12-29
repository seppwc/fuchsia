import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, type Diagnostic } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");
const FAILURE = '{ name: "is closed", input: {}, expect: { error: "closed" } }';
const SUCCESS = '{ name: "is open", input: {}, expect: { output: { id: "1" } } }';
const ORDER = `
  import { aggregate, t } from "fuchsiajs";
  export const Order = aggregate("Order", {
    state: t.object({ id: t.string() }),
    errors: {},
    actions: {},
  });
`;

describe("operations that prove that they work", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ["written inline", "", `[${FAILURE}]`],
    ["in a variable", `const failures = [${FAILURE}] as const;`, "failures"],
    ["in a spread", `const failures = [${FAILURE}] as const;`, "[...failures]"],
  ])("warns about an operation with only failures %s", (_name, before, examples) => {
    const diagnostics = check({ "operations/show.op.ts": operationSource({ before, examples }) });

    expect(diagnostics).toEqual([
      expect.objectContaining({
        rule: "success-example",
        failsFrom: "1.0.0",
        message:
          "Every example of this command() expects an error, so none shows that run() works.",
      }),
    ]);
  });

  it.each([
    ["written inline", "", `[${FAILURE}, ${SUCCESS}]`],
    ["in a variable", `const cases = [${FAILURE}, ${SUCCESS}] as const;`, "cases"],
  ])("accepts an operation with a success %s", (_name, before, examples) => {
    const diagnostics = check({ "operations/show.op.ts": operationSource({ before, examples }) });

    expect(diagnostics).toEqual([]);
  });

  it("accepts an operation that only returns failures", () => {
    const diagnostics = check({
      "operations/show.op.ts": operationSource({
        body: "return fail.closed();",
        examples: `[${FAILURE}]`,
      }),
    });

    expect(diagnostics).toEqual([]);
  });

  it.each([
    'throw new Error("Not implemented");',
    'if (Object.is(input, null)) return fail.closed();\nthrow new Error("Not implemented");',
  ])("warns about an operation that is not finished: %s", (body) => {
    const diagnostics = check({
      "operations/show.op.ts": operationSource({
        body,
        examples: `[${FAILURE}]`,
      }),
    });

    expect(diagnostics.map(({ rule }) => rule)).toEqual(["success-example"]);
  });

  it.each([
    'Order.rehydrate({ id: "1" }, 1);',
    'Order["rehydrate"]({ id: "1" }, 1);',
    'const { rehydrate } = Order;\nrehydrate({ id: "1" }, 1);',
    'const { rehydrate: restore } = Order;\nrestore({ id: "1" }, 1);',
  ])("rejects rehydrate() in run(): %s", (statement) => {
    const diagnostics = check({
      "domain/order.ts": ORDER,
      "operations/show.op.ts": operationSource({
        before: 'import { Order } from "../domain/order";',
        body: `${statement}\nreturn ok({ id: "1" });`,
        examples: `[${SUCCESS}]`,
      }),
    });

    expect(diagnostics.map(({ rule, failsFrom }) => [rule, failsFrom])).toEqual([
      ["no-rehydrate", undefined],
    ]);
  });

  it("rejects rehydrate() in a subscriber", () => {
    const diagnostics = check({
      "domain/order.ts": ORDER,
      "events.ts":
        'import { event, t } from "fuchsiajs";\nexport const OrderPlaced = event("OrderPlaced", t.object({ id: t.string() }));\n',
      "subscribers/restore.subscriber.ts": `
        import { subscriber } from "fuchsiajs";
        import { Order } from "../domain/order";
        import { OrderPlaced } from "../events";
        export const restore = subscriber({
          on: OrderPlaced,
          uses: {},
          run({ event }) {
            Order.rehydrate({ id: event.payload.id }, 1);
          },
        });
      `,
    });

    expect(diagnostics.map(({ rule }) => rule)).toEqual(["no-rehydrate"]);
  });

  it("allows rehydrate() in examples, in an adapter, and of something else", () => {
    const diagnostics = check({
      "domain/order.ts": ORDER,
      "adapters/orders.ts":
        'import { Order } from "../domain/order";\nexport const load = () => Order.rehydrate({ id: "1" }, 1);\n',
      "operations/show.op.ts": operationSource({
        before: `import { Order } from "../domain/order";
          const order = Order.rehydrate({ id: "1" }, 1);
          const plant = { rehydrate: () => "1" };`,
        body: "return ok({ id: plant.rehydrate() });",
        examples: '[{ name: "shows", input: {}, expect: { output: { id: order.state.id } } }]',
      }),
    });

    expect(diagnostics).toEqual([]);
  });

  function operationSource({
    before = "",
    body = 'return ok({ id: "1" });',
    examples,
  }: {
    before?: string;
    body?: string;
    examples: string;
  }): string {
    return `
      import { command, t } from "fuchsiajs";
      ${before}
      export const show = command({
        access: "public",
        schema: {
          input: t.object({}),
          output: t.object({ id: t.string() }),
          errors: { closed: t.void() },
        },
        uses: {},
        async run({ input, ok, fail }) {
          ${body}
        },
        examples: ${examples},
      });
    `;
  }

  /** Checks files of the context "ordering". */
  function check(files: Readonly<Record<string, string>>): Diagnostic[] {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-proven-operations-"));
    tempDirs.push(projectDir);
    const compilerOptions = {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      skipLibCheck: true,
      paths: { fuchsiajs: [CORE_ENTRY] },
    };
    writeFileSync(
      join(projectDir, "tsconfig.json"),
      JSON.stringify({ compilerOptions, include: ["src"] }),
    );
    for (const [path, content] of Object.entries(files)) {
      const target = join(projectDir, "src/contexts/ordering", path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
    return checkProject(projectDir);
  }
});
