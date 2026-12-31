import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, thinRunRule, type Diagnostic } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");

const DOMAIN_SOURCE = `
  import { aggregate, t } from "fuchsiajs";
  export const Order = aggregate("Order", {
    state: t.object({ id: t.string(), status: t.enum(["draft", "shipped"]), totalCents: t.int() }),
    errors: {},
    actions: { touch: ({ state }) => state },
  });
  export const isLate = (state: { status: string }, at: number) => state.status === "draft" && at > 1;
`;

describe("thin-run and the state of an aggregate", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("warns until 1.0.0 about a command that decides on a field", () => {
    const diagnostics = checkCondition('order.state.status === "shipped"');

    expect(diagnostics).toEqual([
      expect.objectContaining({
        rule: "thin-run",
        severity: "warning",
        failsFrom: "1.0.0",
        message:
          'Deciding on "order.state.status" is not allowed inside run(), because the rule belongs to the aggregate.',
      }),
    ]);
  });

  it.each([
    ["part of a condition", 'input.id === "" || order.state.totalCents > 100'],
    ["a negation", "!order.state.totalCents"],
    ["parentheses", '(order.state).status === "shipped"'],
  ])("finds the field in %s", (_name, condition) => {
    expect(checkCondition(condition)).toHaveLength(1);
  });

  it("still reports an error in the same condition", () => {
    const diagnostics = checkCondition("order.state.totalCents * 2 > 100");

    expect(diagnostics.map(({ message }) => message)).toEqual([
      'Deciding on "order.state.totalCents" is not allowed inside run(), because the rule belongs to the aggregate.',
      "Arithmetic operations are not allowed inside run().",
    ]);
  });

  it.each([
    ["a domain function that gets the state", "isLate(order.state, 2)"],
    ["the input", 'input.id === ""'],
    ["the state of something else", 'other.state.status === "shipped"'],
  ])("allows a condition about %s", (_name, condition) => {
    expect(checkCondition(condition)).toEqual([]);
  });

  function checkCondition(condition: string): Diagnostic[] {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-thin-run-"));
    tempDirs.push(projectDir);
    const compilerOptions = {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      allowImportingTsExtensions: true,
      noEmit: true,
      strict: true,
      skipLibCheck: true,
      paths: { fuchsiajs: [CORE_ENTRY] },
    };
    const files = {
      "tsconfig.json": JSON.stringify({ compilerOptions, include: ["src"] }),
      "src/contexts/ordering/domain/order.ts": DOMAIN_SOURCE,
      "src/contexts/ordering/operations/touch-order.op.ts": operationSource(condition),
    };
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(projectDir, path)), { recursive: true });
      writeFileSync(join(projectDir, path), content);
    }
    return checkProject(projectDir, { rules: [thinRunRule] });
  }

  function operationSource(condition: string): string {
    return `
      import { command, repository, t } from "fuchsiajs";
      import { isLate, Order } from "../domain/order.ts";
      const other = { state: { status: "shipped" as "draft" | "shipped" } };
      export const helpers = { isLate, other };
      export const touchOrder = command({
        access: "public",
        schema: { input: t.object({ id: t.string() }), output: t.object({}), errors: { refused: t.void() } },
        uses: { orders: repository(Order) },
        async run({ input, uses, ok, fail }) {
          const order = await uses.orders.get(input.id);
          if (!order) return fail.refused();
          if (${condition}) return fail.refused();
          await uses.orders.save(order);
          return ok({});
        },
        examples: [{ name: "refuses", input: { id: "" }, expect: { error: "refused" } }],
      });
    `;
  }
});
