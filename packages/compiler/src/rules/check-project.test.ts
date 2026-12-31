import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ImportAliases } from "fuchsiajs/internal";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, useFactoryRule } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");

const ORDER_SOURCE = `
  import { aggregate, t } from "fuchsiajs";
  export const Order = aggregate("Order", {
    state: t.object({ id: t.string(), placed: t.boolean() }),
    errors: { alreadyPlaced: t.object({}) },
    actions: {
      place: ({ state, fail }) =>
        state.placed ? fail.alreadyPlaced({}) : { ...state, placed: true },
      touch: ({ state }) => state,
    },
  });
`;

const ORDER_FACTORY_SOURCE = `
  import { factory, t } from "fuchsiajs";
  import { Order } from "./order";
  export const OrderFactory = factory("OrderFactory", {
    creates: { Order },
    errors: { emptyId: t.object({}) },
    methods: {
      draft({ create, fail }, id: string) {
        if (id === "") return fail.emptyId({});
        return create.Order({ id, placed: false });
      },
    },
  });
`;

describe("checkProject", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("allows ports importing domain and subscribers importing another context's index.ts", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": `export interface Order { id: string }\n`,
      "src/contexts/ordering/index.ts": `export const orderPlaced = { name: "OrderPlaced" };\n`,
      "src/contexts/ordering/ports/order-repo.ts": `import type { Order } from "../domain/order";\nexport type OrderRepo = { find(id: string): Promise<Order | null> };\n`,
      "src/contexts/inventory/subscribers/on-order-placed.subscriber.ts": `import { orderPlaced } from "@/ordering";\nexport const subscriber = orderPlaced;\n`,
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics.filter((d) => d.rule === "context-boundary")).toEqual([]);
  });

  it("rejects same-context domain importing from ports", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/ports/order-repo.ts": `export type OrderRepo = { find(id: string): Promise<null> };\n`,
      "src/contexts/ordering/domain/bad-domain.ts": `import type { OrderRepo } from "../ports/order-repo";\nexport type Bad = OrderRepo;\n`,
    });

    const diagnostics = checkProject(projectDir);

    const boundaryDiagnostics = diagnostics.filter((d) => d.rule === "context-boundary");
    expect(boundaryDiagnostics).toHaveLength(1);
    expect(boundaryDiagnostics[0]).toMatchObject({
      file: join(projectDir, "src/contexts/ordering/domain/bad-domain.ts"),
      line: 1,
      rule: "context-boundary",
    });
    expect(boundaryDiagnostics[0]!.message).toContain('Layer "domain" in context "ordering" cannot import from "ports"');
    expect(boundaryDiagnostics[0]!.fix.length).toBeGreaterThan(0);
  });

  it("rejects cross-context operation importing another context's events.ts", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/events.ts": `export const orderPlaced = { name: "OrderPlaced" };\n`,
      "src/contexts/inventory/operations/bad-cross.op.ts": `import { orderPlaced } from "@/ordering/events";\nexport const bad = orderPlaced;\n`,
    });

    const diagnostics = checkProject(projectDir);

    const boundaryDiagnostics = diagnostics.filter((d) => d.rule === "context-boundary");
    expect(boundaryDiagnostics).toHaveLength(1);
    expect(boundaryDiagnostics[0]).toMatchObject({
      file: join(projectDir, "src/contexts/inventory/operations/bad-cross.op.ts"),
      line: 1,
      rule: "context-boundary",
    });
    expect(boundaryDiagnostics[0]!.message).toContain("Cross-context import");
    expect(boundaryDiagnostics[0]!.fix.length).toBeGreaterThan(0);
  });

  it("rejects cross-context subscriber importing another context's domain", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": `export interface Order { id: string }\n`,
      "src/contexts/inventory/subscribers/bad-cross-domain.subscriber.ts": `import type { Order } from "@/ordering/domain/order";\nexport type BadOrder = Order;\n`,
    });

    const diagnostics = checkProject(projectDir);

    const boundaryDiagnostics = diagnostics.filter((d) => d.rule === "context-boundary");
    expect(boundaryDiagnostics).toHaveLength(1);
    expect(boundaryDiagnostics[0]).toMatchObject({
      file: join(projectDir, "src/contexts/inventory/subscribers/bad-cross-domain.subscriber.ts"),
      line: 1,
      rule: "context-boundary",
    });
    expect(boundaryDiagnostics[0]!.message).toContain("Cross-context import");
    expect(boundaryDiagnostics[0]!.fix.length).toBeGreaterThan(0);
  });

  it("allows valid failure-guard if in run and returns no thin-run diagnostics", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/operations/place-order.op.ts": `
        import { command, defineRoles, t } from "fuchsiajs";
        const roles = defineRoles("customer");
        export const placeOrder = command({
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
          },
          access: roles.any("customer"),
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
      "src/contexts/ordering/operations/fifteen.op.ts": `
        import { command, defineRoles, t } from "fuchsiajs";
        const roles = defineRoles("customer");
        export const fifteen = command({
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
          },
          access: roles.any("customer"),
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
      "src/contexts/ordering/operations/test.op.ts": `
        import { command, defineRoles, t } from "fuchsiajs";
        const roles = defineRoles("customer");
        export const test = command({
          schema: {
            input: t.object({ id: t.string(), count: t.int(), items: t.array(t.string()) }),
            output: t.object({ id: t.string() }),
          },
          access: roles.any("customer"),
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
      "src/contexts/ordering/operations/with-helper.op.ts": `
        import { command, defineRoles, t } from "fuchsiajs";
        const roles = defineRoles("customer");
        function formatId(id: string): string {
          return id;
        }
        export const withHelper = command({
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
          },
          access: roles.any("customer"),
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
      "src/contexts/ordering/operations/get-order.op.ts": `
        import { defineRoles, query, t } from "fuchsiajs";
        const roles = defineRoles("customer");
        export const getOrder = query({
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
          },
          access: roles.any("customer"),
          examples: [{ name: "ok", input: { id: "1" }, actor: { id: "u1", role: "customer" }, expect: { output: { id: "1" } } }],
          async run({ input, ok }) {
            return ok({ id: input.id });
          },
        });
      `,
      "src/contexts/ordering/operations/place-order.op.ts": `
        import { command, defineRoles, t } from "fuchsiajs";
        import { getOrder } from "./get-order.op";
        const roles = defineRoles("customer");
        export const placeOrder = command({
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
          },
          access: roles.any("customer"),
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
      "src/contexts/ordering/operations/check-role.op.ts": `
        import { command, defineRoles, t } from "fuchsiajs";
        const roles = defineRoles("customer");
        export const checkRole = command({
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ role: t.string() }),
          },
          access: roles.any("customer"),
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
      "src/contexts/ordering/operations/missing-access.op.ts": `
        import { query, t } from "fuchsiajs";
        export const missingAccess = query({
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
          },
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
    expect(opDiagnostics[0]!.fix).toContain('access: roles.any("<role>")');
  });

  it("rejects operation missing examples property", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/operations/missing-examples.op.ts": `
        import { query, t } from "fuchsiajs";
        export const missingExamples = query({
          access: "public",
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
          },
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
      "src/contexts/ordering/operations/empty-examples.op.ts": `
        import { query, t } from "fuchsiajs";
        export const emptyExamples = query({
          access: "public",
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
          },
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

  it.each([
    { name: "dropped", body: "order.place();" },
    { name: "voided", body: "void order.place();" },
    { name: "kept in a variable that nothing reads", body: "const result = order.place();" },
  ])("rejects an action result that is $name", ({ body }) => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": ORDER_SOURCE,
      "src/contexts/ordering/operations/place-order.op.ts": placeOrderSource(body),
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics).toEqual([
      expect.objectContaining({
        rule: "checked-action-result",
        line: 14,
        message: "The result of order.place() is ignored, but the action can fail.",
      }),
    ]);
  });

  it("allows ignoring the result of an action that cannot fail", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": ORDER_SOURCE,
      "src/contexts/ordering/operations/place-order.op.ts": placeOrderSource("order.touch();"),
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics).toEqual([]);
  });

  it("rejects an ignored action result in a subscriber, and allows one that is handled", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": ORDER_SOURCE,
      "src/contexts/ordering/ports/order-repository.ts": `
        import { repository } from "fuchsiajs";
        import { Order } from "../domain/order";
        export const OrderRepository = repository(Order);
      `,
      "src/contexts/ordering/events.ts": `
        import { event, t } from "fuchsiajs";
        export const Paid = event("Paid", t.object({ orderId: t.string() }));
      `,
      "src/contexts/ordering/subscribers/ignore-failure.subscriber.ts": placeOnPaidSource(
        "ignoreFailure",
        "order.place();",
      ),
      "src/contexts/ordering/subscribers/handle-failure.subscriber.ts": placeOnPaidSource(
        "handleFailure",
        "if (!order.place().ok) return;",
      ),
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics).toEqual([
      expect.objectContaining({
        rule: "checked-action-result",
        file: join(projectDir, "src/contexts/ordering/subscribers/ignore-failure.subscriber.ts"),
      }),
    ]);
  });

  it("rejects creating an aggregate in run without its factory", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": ORDER_SOURCE,
      "src/contexts/ordering/domain/order-factory.ts": ORDER_FACTORY_SOURCE,
      "src/contexts/ordering/operations/place-order.op.ts": placeOrderSource(
        "if (!order.place().ok) return ok({ id: input.id });",
      ),
    });

    const diagnostics = checkProject(projectDir, { rules: [useFactoryRule] });

    expect(diagnostics).toEqual([
      expect.objectContaining({
        rule: "use-factory",
        line: 13,
        message: "Order.create() skips the rules of OrderFactory.",
      }),
    ]);
  });

  it("allows a factory in run, and create() of its aggregate in examples", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": ORDER_SOURCE,
      "src/contexts/ordering/domain/order-factory.ts": ORDER_FACTORY_SOURCE,
      "src/contexts/ordering/operations/draft-order.op.ts": `
        import { command, t } from "fuchsiajs";
        import { Order } from "../domain/order";
        import { OrderFactory } from "../domain/order-factory";
        const expected = Order.create({ id: "1", placed: false });
        export const draftOrder = command({
          access: "public",
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
            errors: OrderFactory.errors.pick("emptyId"),
          },
          uses: {},
          run({ input, ok }) {
            const drafted = OrderFactory.draft(input.id);
            if (!drafted.ok) return drafted;
            return ok({ id: drafted.value.state.id });
          },
          examples: [
            { name: "ok", input: { id: "1" }, expect: { output: { id: expected.state.id } } },
          ],
        });
      `,
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics).toEqual([]);
  });

  it.each([
    {
      name: "returns one of two kinds",
      body: `return last4 === "" ? create.BankPayment({ id }) : create.CardPayment({ id });`,
    },
    {
      name: "drops a second kind",
      body: `create.BankPayment({ id }); return create.CardPayment({ id });`,
    },
    {
      name: "chooses which kind to create first",
      body: `const build = last4 === "" ? create.BankPayment : create.CardPayment; return build({ id });`,
    },
  ])("rejects a factory method that $name", ({ body }) => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/payments/domain/payment-factory.ts": paymentFactorySource(body),
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics).toEqual([
      expect.objectContaining({
        rule: "single-create",
        message: expect.stringMatching(
          /^PaymentFactory\.start\(\) creates more than one kind of aggregate: (BankPayment, CardPayment|CardPayment, BankPayment)\.$/,
        ),
      }),
    ]);
  });

  it("allows a factory method that creates one kind in several places", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/payments/domain/payment-factory.ts": paymentFactorySource(`
        if (last4 === "") return fail.noCard({});
        if (last4 === "0000") return create.CardPayment({ id: "test" });
        return create.CardPayment({ id });
      `),
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics).toEqual([]);
  });

  it("allows an if that returns the failed result of an aggregate action", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/domain/order.ts": ORDER_SOURCE,
      "src/contexts/ordering/operations/place-order.op.ts": `
        import { command, t } from "fuchsiajs";
        import { Order } from "../domain/order";
        export const placeOrder = command({
          access: "public",
          schema: {
            input: t.object({ id: t.string() }),
            output: t.object({ id: t.string() }),
            errors: Order.errors.pick("alreadyPlaced"),
          },
          uses: {},
          examples: [{ name: "ok", input: { id: "1" }, expect: { output: { id: "1" } } }],
          run({ input, ok }) {
            const order = Order.create({ id: input.id, placed: false });
            const placed = order.place();
            if (!placed.ok) return placed;
            return ok({ id: order.state.id });
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics).toEqual([]);
  });

  it.each([
    {
      name: "ternary",
      expectedMessage: "Conditional expressions are not allowed",
      body: `return ok({ id: input.count > 1 ? "many" : "one" });`,
    },
    {
      name: "conditional call",
      expectedMessage: "Conditional expressions are not allowed",
      body: `input.count > 1 && console.log(input.id); return ok({ id: input.id });`,
    },
    {
      name: ".forEach call",
      expectedMessage: "Array .forEach() is not allowed",
      body: `input.items.forEach((x) => console.log(x)); return ok({ id: input.id });`,
    },
    {
      name: "if that returns a success through a variable",
      expectedMessage: "failure guard if",
      body: `const done = ok({ id: "1" }); if (input.id === "1") return done; return ok({ id: input.id });`,
    },
  ])("rejects a $name in run", ({ body, expectedMessage }) => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/operations/test.op.ts": `
        import { command, t } from "fuchsiajs";
        export const test = command({
          access: "public",
          schema: {
            input: t.object({ id: t.string(), count: t.int(), items: t.array(t.string()) }),
            output: t.object({ id: t.string() }),
            errors: {},
          },
          uses: {},
          examples: [{ name: "ok", input: { id: "1", count: 1, items: [] }, expect: { output: { id: "1" } } }],
          run({ input, ok }) {
            ${body}
          },
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    expect(diagnostics.map((d) => d.message)).toEqual([expect.stringContaining(expectedMessage)]);
  });

  it.each([
    "const { role } = actor!; return ok({ role });",
    'return ok({ role: actor!["role"] });',
    "return ok({ role: (actor!).role });",
  ])("rejects reading the role with: %s", (body) => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/operations/read-role.op.ts": `
        import { query, t } from "fuchsiajs";
        export const readRole = query({
          access: "public",
          schema: {
            input: t.object({}),
            output: t.object({ role: t.string() }),
            errors: {},
          },
          uses: {},
          examples: [{ name: "ok", input: {}, expect: { output: { role: "staff" } } }],
          run({ actor, ok }) { ${body} },
        });
      `,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    expect(diagnostics.map((d) => d.message)).toEqual([expect.stringContaining("actor.role")]);
  });

  it.each([
    'import { price } from "~/utils/pricing";\nexport const total = price;',
    'export const load = () => import("~/utils/pricing");',
    'export type Price = import("~/utils/pricing").Price;',
  ])("rejects an access file that reaches outside the context layout: %s", (source) => {
    const projectDir = createTempProject(tempDirs, {
      "src/utils/pricing.ts": "export type Price = number;\nexport const price: Price = 1;\n",
      "src/contexts/ordering/access/prices.ts": source,
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics.map((d) => d.message)).toEqual([
      expect.stringContaining("outside the context layout"),
    ]);
  });

  it("allows an adapter to import infrastructure outside the context layout", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/infra/database.ts": "export const database = {};\n",
      "src/contexts/ordering/adapters/orders.ts": `export { database } from "~/infra/database";\n`,
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics).toEqual([]);
  });

  it("rejects an import with a computed path", () => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/access/prices.ts":
        "export const load = (path: string) => import(path);\n",
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics.map((d) => d.message)).toEqual([
      expect.stringContaining("computed path"),
    ]);
  });

  it.each([
    ["src/contexts/ordering/operations/placeOrder.op.ts", "operations/<name>.op.ts"],
    ["src/contexts/ordering/services/pricing.ts", 'Unknown folder "services"'],
    ["src/contexts/ordering/helpers.ts", "Only index.ts, schemas.ts, events.ts, and package.ts"],
  ])("rejects the misplaced file %s", (path, reason) => {
    const projectDir = createTempProject(tempDirs, { [path]: "export {};\n" });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics).toEqual([
      expect.objectContaining({
        rule: "context-layout",
        file: join(projectDir, path),
        message: expect.stringContaining(reason),
      }),
    ]);
  });

  it("rejects a project without src/contexts", () => {
    const projectDir = createTempProject(tempDirs, {
      "contexts/ordering/domain/order.ts": "export {};\n",
    });

    const diagnostics = checkProject(projectDir);

    expect(diagnostics.map((d) => d.rule)).toEqual(["context-layout"]);
  });

  it.each([
    {
      name: "a config held in a variable",
      source: `const config = { run() {} };\nexport const getOrder = query(config as never);`,
      expectedMessage: "must receive an object literal",
    },
    {
      name: "a spread config",
      source: `const base = {};\nexport const getOrder = query({ ...base, access: "public", examples: [{}], run() {} } as never);`,
      expectedMessage: "must receive an object literal",
    },
    {
      name: "a handler held in a variable",
      source: `const handlers = { run() {} };\nexport const getOrder = query({ access: "public", examples: [{}], run: handlers.run } as never);`,
      expectedMessage: "must define run() inline",
    },
    {
      name: "a default export",
      source: `export default query({ access: "public", examples: [{}], run() {} } as never);`,
      expectedMessage: 'must export only "getOrder", defined with command({ ... }) or query({ ... })',
    },
    {
      name: "a name that differs from the file",
      source: `export const findOrder = query({ access: "public", examples: [{}], run() {} } as never);`,
      expectedMessage: 'must export only "getOrder"',
    },
    {
      name: "a second exported value",
      source: `export const getOrder = query({ access: "public", examples: [{}], run() {} } as never);\nexport const extra = 1;`,
      expectedMessage: 'must export only "getOrder"',
    },
  ])("rejects $name, which the other rules cannot read", ({ source, expectedMessage }) => {
    const projectDir = createTempProject(tempDirs, {
      "src/contexts/ordering/operations/get-order.op.ts": `import { query } from "fuchsiajs";\n${source}\n`,
    });

    const diagnostics = checkProject(projectDir, { typeCheck: false });

    expect(diagnostics.map((d) => d.message)).toEqual([expect.stringContaining(expectedMessage)]);
  });
});

function paymentFactorySource(body: string): string {
  return `
    import { aggregate, factory, t } from "fuchsiajs";
    const state = t.object({ id: t.string() });
    const CardPayment = aggregate("CardPayment", { state, errors: {}, actions: {} });
    const BankPayment = aggregate("BankPayment", { state, errors: {}, actions: {} });
    export const PaymentFactory = factory("PaymentFactory", {
      creates: { CardPayment, BankPayment },
      errors: { noCard: t.object({}) },
      methods: {
        start({ create, fail }, id: string, last4: string) {
          ${body}
        },
        byBank: ({ create }, id: string) => create.BankPayment({ id }),
      },
    });
  `;
}

function placeOrderSource(body: string): string {
  return `
    import { command, t } from "fuchsiajs";
    import { Order } from "../domain/order";
    export const placeOrder = command({
      access: "public",
      schema: {
        input: t.object({ id: t.string() }),
        output: t.object({ id: t.string() }),
        errors: Order.errors.pick("alreadyPlaced"),
      },
      uses: {},
      run({ input, ok }) {
        const order = Order.create({ id: input.id, placed: false });
        ${body}
        return ok({ id: order.state.id });
      },
      examples: [{ name: "ok", input: { id: "1" }, expect: { output: { id: "1" } } }],
    });
  `;
}

function placeOnPaidSource(subscriberName: string, body: string): string {
  return `
    import { subscriber } from "fuchsiajs";
    import { Paid } from "../events";
    import { OrderRepository } from "../ports/order-repository";
    export const ${subscriberName} = subscriber({
      on: Paid,
      uses: { orders: OrderRepository },
      async run({ event, uses }) {
        const order = await uses.orders.get(event.payload.orderId);
        if (!order) return;
        ${body}
        await uses.orders.save(order);
      },
    });
  `;
}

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
        ...ImportAliases.tsconfigPaths,
        "fuchsiajs": [CORE_ENTRY],
      },
    },
    include: ["src"],
  };
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(tsconfig, null, 2), "utf8");

  for (const [relativePath, content] of Object.entries(files)) {
    const fullPath = join(dir, relativePath);
    mkdirSync(join(fullPath, ".."), { recursive: true });
    writeFileSync(fullPath, content, "utf8");
  }

  return dir;
}
