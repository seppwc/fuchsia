import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");

describe("checkProject", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("allows ports importing domain and policies importing another context's events.ts", () => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/domain/order.ts": `export interface Order { id: string }\n`,
      "contexts/ordering/events.ts": `export const orderPlaced = { name: "OrderPlaced" };\n`,
      "contexts/ordering/ports/order-repo.ts": `import type { Order } from "../domain/order";\nexport type OrderRepo = { find(id: string): Promise<Order | null> };\n`,
      "contexts/inventory/policies/on-order-placed.policy.ts": `import { orderPlaced } from "../../ordering/events";\nexport const policy = orderPlaced;\n`,
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics.filter((d) => d.rule === "context-boundary")).toEqual([]);
  });

  it("rejects same-context domain importing from ports", () => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/ports/order-repo.ts": `export type OrderRepo = { find(id: string): Promise<null> };\n`,
      "contexts/ordering/domain/bad-domain.ts": `import type { OrderRepo } from "../ports/order-repo";\nexport type Bad = OrderRepo;\n`,
    });

    const diagnostics = checkProject(projectDir);

    const boundaryDiagnostics = diagnostics.filter((d) => d.rule === "context-boundary");
    expect(boundaryDiagnostics).toHaveLength(1);
    expect(boundaryDiagnostics[0]).toMatchObject({
      file: join(projectDir, "contexts/ordering/domain/bad-domain.ts"),
      line: 1,
      rule: "context-boundary",
    });
    expect(boundaryDiagnostics[0]!.message).toContain('Layer "domain" in context "ordering" cannot import from "ports"');
    expect(boundaryDiagnostics[0]!.fix.length).toBeGreaterThan(0);
  });

  it("rejects cross-context operation importing another context's events.ts", () => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/events.ts": `export const orderPlaced = { name: "OrderPlaced" };\n`,
      "contexts/inventory/operations/bad-cross.op.ts": `import { orderPlaced } from "../../ordering/events";\nexport const bad = orderPlaced;\n`,
    });

    const diagnostics = checkProject(projectDir);

    const boundaryDiagnostics = diagnostics.filter((d) => d.rule === "context-boundary");
    expect(boundaryDiagnostics).toHaveLength(1);
    expect(boundaryDiagnostics[0]).toMatchObject({
      file: join(projectDir, "contexts/inventory/operations/bad-cross.op.ts"),
      line: 1,
      rule: "context-boundary",
    });
    expect(boundaryDiagnostics[0]!.message).toContain("Cross-context import");
    expect(boundaryDiagnostics[0]!.fix.length).toBeGreaterThan(0);
  });

  it("rejects cross-context policy importing another context's domain", () => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/domain/order.ts": `export interface Order { id: string }\n`,
      "contexts/inventory/policies/bad-cross-domain.policy.ts": `import type { Order } from "../../ordering/domain/order";\nexport type BadOrder = Order;\n`,
    });

    const diagnostics = checkProject(projectDir);

    const boundaryDiagnostics = diagnostics.filter((d) => d.rule === "context-boundary");
    expect(boundaryDiagnostics).toHaveLength(1);
    expect(boundaryDiagnostics[0]).toMatchObject({
      file: join(projectDir, "contexts/inventory/policies/bad-cross-domain.policy.ts"),
      line: 1,
      rule: "context-boundary",
    });
    expect(boundaryDiagnostics[0]!.message).toContain("Cross-context import");
    expect(boundaryDiagnostics[0]!.fix.length).toBeGreaterThan(0);
  });

  it("allows valid failure-guard if in run and returns no thin-run diagnostics", () => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/operations/place-order.op.ts": `
        import { command, defineRoles, t } from "@fuchsiajs/core";
        const roles = defineRoles(["customer"] as const);
        export default command({
          input: t.object({ id: t.string() }),
          output: t.object({ id: t.string() }),
          access: roles.customer,
          examples: [{ name: "ok", input: { id: "1" }, actor: { id: "u1", role: "customer" }, expect: { output: { id: "1" } } }],
          async run({ input, ok, fail }) {
            if (!input.id) {
              return fail.invalidInput({ field: "id" });
            }
            return ok({ id: input.id });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics.filter((d) => d.rule === "thin-run")).toEqual([]);
  });

  it("allows exactly 15 statements in run", () => {
    const body = [
      ...Array.from({ length: 14 }, (_, idx) => `const s${idx} = input.id;`),
      `return ok({ id: s0 });`,
    ].join("\n");
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/operations/fifteen.op.ts": `
        import { command, defineRoles, t } from "@fuchsiajs/core";
        const roles = defineRoles(["customer"] as const);
        export default command({
          input: t.object({ id: t.string() }),
          output: t.object({ id: t.string() }),
          access: roles.customer,
          examples: [{ name: "ok", input: { id: "1" }, actor: { id: "u1", role: "customer" }, expect: { output: { id: "1" } } }],
          async run({ input, ok }) {
            ${body}
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics.filter((d) => d.rule === "thin-run")).toEqual([]);
  });

  it.each([
    {
      name: "non-failure if (returns ok)",
      expectedMessage: "failure guard if",
      body: `
        if (input.id === "1") {
          return ok({ id: "1" });
        }
        return ok({ id: input.id });
      `,
    },
    {
      name: "if with else branch",
      expectedMessage: "failure guard if",
      body: `
        if (!input.id) {
          return fail.invalidInput();
        } else {
          return ok({ id: input.id });
        }
      `,
    },
    {
      name: "for loop",
      expectedMessage: "Loops are not allowed",
      body: `
        for (let i = 0; i < 2; i++) {}
        return ok({ id: input.id });
      `,
    },
    {
      name: "while loop",
      expectedMessage: "Loops are not allowed",
      body: `
        while (false) {}
        return ok({ id: input.id });
      `,
    },
    {
      name: "arithmetic expression",
      expectedMessage: "Arithmetic operations are not allowed",
      body: `
        const total = input.count + 1;
        return ok({ id: String(total) });
      `,
    },
    {
      name: "switch statement",
      expectedMessage: "switch statements are not allowed",
      body: `
        switch (input.id) {
          default:
            return ok({ id: input.id });
        }
      `,
    },
    {
      name: ".filter call",
      expectedMessage: "Array .filter() is not allowed",
      body: `
        const kept = input.items.filter((x) => x.length > 0);
        return ok({ id: kept[0] ?? "" });
      `,
    },
    {
      name: ".reduce call",
      expectedMessage: "Array .reduce() is not allowed",
      body: `
        const joined = input.items.reduce((acc, x) => acc, "");
        return ok({ id: joined });
      `,
    },
    {
      name: "local helper function inside run",
      expectedMessage: "Local helper functions are not allowed",
      body: `
        function helper(v: string) { return v; }
        return ok({ id: helper(input.id) });
      `,
    },
    {
      name: "more than 15 statements in run",
      expectedMessage: "exceeding the maximum of 15",
      body: [
        ...Array.from({ length: 15 }, (_, idx) => `const s${idx} = input.id;`),
        `return ok({ id: s0 });`,
      ].join("\n"),
    },
  ])("rejects $name in run", ({ body, expectedMessage }) => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/operations/test.op.ts": `
        import { command, defineRoles, t } from "@fuchsiajs/core";
        const roles = defineRoles(["customer"] as const);
        export default command({
          input: t.object({ id: t.string(), count: t.int(), items: t.array(t.string()) }),
          output: t.object({ id: t.string() }),
          access: roles.customer,
          examples: [{ name: "ok", input: { id: "1", count: 1, items: [] }, actor: { id: "u1", role: "customer" }, expect: { output: { id: "1" } } }],
          async run({ input, ok, fail }) {
            ${body}
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir);

    const thinRunDiagnostics = diagnostics.filter((d) => d.rule === "thin-run");
    expect(thinRunDiagnostics).toHaveLength(1);
    expect(thinRunDiagnostics[0]!.message).toContain(expectedMessage);
    expect(thinRunDiagnostics[0]!.fix.length).toBeGreaterThan(0);
  });

  it("rejects top-level helper functions in operation files", () => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/operations/with-helper.op.ts": `
        import { command, defineRoles, t } from "@fuchsiajs/core";
        const roles = defineRoles(["customer"] as const);
        function formatId(id: string): string {
          return id;
        }
        export default command({
          input: t.object({ id: t.string() }),
          output: t.object({ id: t.string() }),
          access: roles.customer,
          examples: [{ name: "ok", input: { id: "1" }, actor: { id: "u1", role: "customer" }, expect: { output: { id: "1" } } }],
          async run({ input, ok }) {
            return ok({ id: formatId(input.id) });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir);

    const thinRunDiagnostics = diagnostics.filter((d) => d.rule === "thin-run");
    expect(thinRunDiagnostics).toHaveLength(1);
    expect(thinRunDiagnostics[0]!.message).toContain("Helper functions are not allowed");
  });

  it("rejects operation calling another operation", () => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/operations/get-order.op.ts": `
        import { defineRoles, query, t } from "@fuchsiajs/core";
        const roles = defineRoles(["customer"] as const);
        export default query({
          input: t.object({ id: t.string() }),
          output: t.object({ id: t.string() }),
          access: roles.customer,
          examples: [{ name: "ok", input: { id: "1" }, actor: { id: "u1", role: "customer" }, expect: { output: { id: "1" } } }],
          async run({ input, ok }) {
            return ok({ id: input.id });
          },
        });
      `,
      "contexts/ordering/operations/place-order.op.ts": `
        import { command, defineRoles, t } from "@fuchsiajs/core";
        import getOrder from "./get-order.op";
        const roles = defineRoles(["customer"] as const);
        export default command({
          input: t.object({ id: t.string() }),
          output: t.object({ id: t.string() }),
          access: roles.customer,
          examples: [{ name: "ok", input: { id: "1" }, actor: { id: "u1", role: "customer" }, expect: { output: { id: "1" } } }],
          async run({ input, actor, ok }) {
            return getOrder.run({ input, actor, uses: {}, ok, fail: {} as never });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir);

    const opDiagnostics = diagnostics.filter((d) => d.rule === "operation-rules");
    expect(opDiagnostics).toHaveLength(2);
    expect(opDiagnostics.map((d) => d.message)).toEqual([
      "Operations must not import or call other operations.",
      "Operations must not call another operation's run().",
    ]);
    expect(opDiagnostics[0]!.fix.length).toBeGreaterThan(0);
  });

  it("rejects actor.role in run", () => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/operations/check-role.op.ts": `
        import { command, defineRoles, t } from "@fuchsiajs/core";
        const roles = defineRoles(["customer"] as const);
        export default command({
          input: t.object({ id: t.string() }),
          output: t.object({ role: t.string() }),
          access: roles.customer,
          examples: [{ name: "ok", input: { id: "1" }, actor: { id: "u1", role: "customer" }, expect: { output: { role: "customer" } } }],
          async run({ actor, ok }) {
            return ok({ role: actor.role });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir);

    const opDiagnostics = diagnostics.filter((d) => d.rule === "operation-rules");
    expect(opDiagnostics).toHaveLength(1);
    expect(opDiagnostics[0]!.message).toContain("actor.role");
  });

  it("rejects operation missing access property", () => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/operations/missing-access.op.ts": `
        import { query, t } from "@fuchsiajs/core";
        export default query({
          input: t.object({ id: t.string() }),
          output: t.object({ id: t.string() }),
          examples: [{ name: "ok", input: { id: "1" }, actor: null, expect: { output: { id: "1" } } }],
          async run({ input, ok }) {
            return ok({ id: input.id });
          },
        } as never);
      `,
    });

    const diagnostics = checkProject(projectDir);

    const opDiagnostics = diagnostics.filter((d) => d.rule === "operation-rules");
    expect(opDiagnostics).toHaveLength(1);
    expect(opDiagnostics[0]!.message).toContain("access");
  });

  it("rejects operation missing examples property", () => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/operations/missing-examples.op.ts": `
        import { query, t } from "@fuchsiajs/core";
        export default query({
          access: "public",
          input: t.object({ id: t.string() }),
          output: t.object({ id: t.string() }),
          async run({ input, ok }) {
            return ok({ id: input.id });
          },
        } as never);
      `,
    });

    const diagnostics = checkProject(projectDir);

    const opDiagnostics = diagnostics.filter((d) => d.rule === "operation-rules");
    expect(opDiagnostics).toHaveLength(1);
    expect(opDiagnostics[0]!.message).toContain("examples");
  });

  it("rejects operation with empty examples array", () => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/operations/empty-examples.op.ts": `
        import { query, t } from "@fuchsiajs/core";
        export default query({
          access: "public",
          input: t.object({ id: t.string() }),
          output: t.object({ id: t.string() }),
          examples: [],
          async run({ input, ok }) {
            return ok({ id: input.id });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir);

    const opDiagnostics = diagnostics.filter((d) => d.rule === "operation-rules");
    expect(opDiagnostics).toHaveLength(1);
    expect(opDiagnostics[0]!.message).toContain("examples");
  });
});

function createTempProject(
  tempDirs: string[],
  files: Record<string, string>,
): string {
  const dir = mkdtempSync(join(tmpdir(), "fuchsia-compiler-test-"));
  tempDirs.push(dir);

  const tsconfig = {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      paths: {
        "@fuchsiajs/core": [CORE_ENTRY],
      },
    },
    include: ["contexts/**/*.ts"],
  };
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(tsconfig, null, 2), "utf8");

  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = join(dir, relativePath);
    mkdirSync(join(fullPath, ".."), { recursive: true });
    writeFileSync(fullPath, content, "utf8");
  }

  return dir;
}
