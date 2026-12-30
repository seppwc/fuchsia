import { describe, expect, it } from "vitest";
import { rule, testRule, type TeamRuleConfig, type TeamRuleContext } from "../index";

const ORDER_FILE = "src/contexts/ordering/operations/place-order.op.ts";
const PROBLEM = { message: "Wrong.", fix: "Fix it." };

describe("rule", () => {
  it("reports where the problem is, how to solve it, and why it matters", () => {
    const noMoment = createRule(({ findImports, report }) => {
      for (const { node } of findImports("moment")) {
        report(node, { message: "Do not use moment.", fix: "Use Temporal." });
      }
    });

    const problems = testRule(noMoment, { "src/dates.ts": '\nimport moment from "moment";' });

    expect(problems).toEqual([
      {
        file: "src/dates.ts",
        line: 2,
        column: 1,
        rule: "acme/example",
        message: "Do not use moment.",
        fix: "Use Temporal.",
        why: "Because.",
      },
    ]);
  });

  it("does not check the rules themselves", () => {
    const noMoment = createRule(({ findImports, report }) =>
      findImports("moment").forEach(({ node }) => report(node, PROBLEM)),
    );

    const problems = testRule(noMoment, { "rules/no-moment.test.ts": 'import "moment";' });

    expect(problems).toEqual([]);
  });

  it.each([
    ["no-team", { why: "Because." }, 'Invalid rule name "no-team"'],
    ["Acme/rule", { why: "Because." }, 'Invalid rule name "Acme/rule"'],
    ["acme/rule", { why: " " }, 'Rule "acme/rule" needs a "why".'],
  ])("rejects %s with %o", (name, { why }, message) => {
    expect(() => rule(name as "acme/rule", { why, check: () => {} })).toThrow(message);
  });

  it.each<[string, TeamRuleConfig["check"]]>([
    ["report() needs a \"fix\"", ({ sourceFiles, report }) => report(sourceFiles[0]!, { ...PROBLEM, fix: "" })],
    ["check() must not be async", async () => {}],
  ])("names the rule in the error: %s", (message, check) => {
    expect(() => testRule(createRule(check), { "src/a.ts": "" })).toThrow(
      `Rule "acme/example" failed: ${message}`,
    );
  });
});

describe("the finders of a rule", () => {
  it("finds definitions under any name, with their options", () => {
    const found = inspect(
      ({ findDefinitions }) =>
        findDefinitions("command", "event").map(({ kind, name, path, context, option }) => ({
          kind,
          name,
          path,
          context,
          access: option("access")?.getText() ?? null,
          run: option("run") !== null,
        })),
      {
        [ORDER_FILE]: `import { command as define, event, query, t } from "fuchsiajs";
          export const placeOrder = define({ access: "public", run() {} } as never);
          export const getOrder = query({} as never);
          export const OrderPlaced = event("OrderPlaced", t.object({}));`,
      },
    );

    expect(found).toEqual([
      { kind: "command", name: "placeOrder", path: ORDER_FILE, context: "ordering", access: '"public"', run: true },
      { kind: "event", name: "OrderPlaced", path: ORDER_FILE, context: "ordering", access: null, run: false },
    ]);
  });

  it("knows every function that defines something", () => {
    const kinds = [
      "adapter", "aggregate", "command", "contract", "entity", "event", "factory", "guard", "page",
      "query", "readPort", "repository", "saga", "step", "strategy", "subscriber", "value", "writePort",
    ];

    const found = inspect(({ findDefinitions }) => findDefinitions().map(({ kind }) => kind), {
      "src/all.ts": `import { ${kinds.join(", ")} } from "fuchsiajs";
        ${kinds.map((kind) => `(${kind} as Function)();\n${kind}({} as never);`).join("\n")}`,
    });

    expect(found).toEqual(kinds);
  });

  it("ignores a function that only has the name of one from fuchsiajs", () => {
    const found = inspect(({ findDefinitions }) => findDefinitions("query"), {
      "src/database.ts": 'import "fuchsiajs"; const query = (sql: object) => sql; query({});',
    });

    expect(found).toEqual([]);
  });

  it("finds a package and its subpaths, but not one that starts the same", () => {
    const found = inspect(
      ({ findImports }) => findImports("lodash").map(({ specifier }) => specifier),
      { "src/a.ts": 'import "lodash"; import "lodash/map"; import "lodash-es"; import("lodash");' },
    );

    expect(found).toEqual(["lodash", "lodash/map", "lodash"]);
  });

  it("finds globals, but not a variable with the same name", () => {
    const found = inspect(
      ({ findGlobals }) =>
        findGlobals("console").map(({ path, context, members }) => ({ path, context, members })),
      {
        "src/a.ts": "globalThis.console.log(1);",
        "src/b.ts": "export {}; const console = { log() {} }; console.log();",
      },
    );

    expect(found).toEqual([{ path: "src/a.ts", context: null, members: ["log"] }]);
  });

  function inspect<Found>(
    find: (ctx: TeamRuleContext) => readonly Found[],
    files: Readonly<Record<string, string>>,
  ): readonly Found[] {
    let found: readonly Found[] = [];
    testRule(createRule((ctx) => { found = find(ctx); }), files);
    return found;
  }
});

function createRule(check: TeamRuleConfig["check"]) {
  return rule("acme/example", { why: "Because.", check });
}
