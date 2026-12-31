import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { ImportAliases } from "fuchsiajs/internal";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");
const SAGA_DIR = "src/contexts/ordering/sagas/fulfil-order";
const IGNORE_FAILURE = "order.cancel(); await uses.orders.save(order);";
const SAVE_TWICE = "await uses.orders.save(order); await uses.orders.save(order);";

describe("rules for sagas", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("accepts a saga that lists the steps in its folder", () => {
    const diagnostics = check({
      "fulfil-order.saga.ts": sagaSource({ steps: "[reserveStock]" }),
      "steps/reserve-stock.step.ts": stepSource({ name: "reserveStock" }),
    });

    expect(diagnostics).toEqual([]);
  });

  it.each([
    { steps: "[]", message: "saga() must list at least one step inline." },
    { steps: "allSteps", message: "saga() must list at least one step inline." },
    { steps: "[reserveStock, ...allSteps]", message: '"...allSteps" is not a step' },
    { steps: "[reserveStock, inlineStep]", message: '"inlineStep" is not a step' },
  ])("rejects steps: $steps", ({ steps, message }) => {
    const diagnostics = check({
      "fulfil-order.saga.ts": sagaSource({ steps }),
      "steps/reserve-stock.step.ts": stepSource({ name: "reserveStock" }),
    });

    expect(diagnostics[0]).toMatchObject({
      file: "fulfil-order.saga.ts",
      rule: "saga-steps",
      message: expect.stringContaining(message),
    });
  });

  it("rejects a step that its saga does not list", () => {
    const diagnostics = check({
      "fulfil-order.saga.ts": sagaSource({ steps: "[reserveStock]" }),
      "steps/reserve-stock.step.ts": stepSource({ name: "reserveStock" }),
      "steps/ship-order.step.ts": stepSource({ name: "shipOrder" }),
    });

    expect(diagnostics).toEqual([
      expect.objectContaining({ file: "steps/ship-order.step.ts", rule: "saga-steps" }),
    ]);
  });

  it("rejects a step from another saga", () => {
    const diagnostics = check({
      "fulfil-order.saga.ts": sagaSource({ steps: "[reserveStock]", from: "../refund/steps" }),
      "../refund/steps/reserve-stock.step.ts": stepSource({
        name: "reserveStock",
        stateFrom: "@/ordering/sagas/fulfil-order/fulfil-order.state",
      }),
    });

    expect(diagnostics[0]?.message).toBe(
      '"reserveStock" is not a step in the steps/ folder of this saga.',
    );
  });

  it("rejects a step that is not exported under the name of its file", () => {
    const diagnostics = check({
      "fulfil-order.saga.ts": sagaSource({ steps: "[reserveStock]" }),
      "steps/reserve-stock.step.ts": `${stepSource({ name: "reserveStock" })}
        export const extra = 1;`,
    });

    expect(diagnostics).toEqual([
      expect.objectContaining({ file: "steps/reserve-stock.step.ts", rule: "context-layout" }),
    ]);
  });

  it.each([
    { handler: "run", body: SAVE_TWICE, rule: "single-save" },
    { handler: "undo", body: SAVE_TWICE, rule: "single-save" },
    { handler: "onFailed", body: SAVE_TWICE, rule: "single-save" },
    { handler: "run", body: IGNORE_FAILURE, rule: "checked-action-result" },
    { handler: "undo", body: IGNORE_FAILURE, rule: "checked-action-result" },
    { handler: "onFailed", body: IGNORE_FAILURE, rule: "checked-action-result" },
    { handler: "run", body: 'const total = 1 + order.state.id.length;', rule: "thin-run" },
  ])("applies $rule to $handler()", ({ handler, body, rule }) => {
    const diagnostics = check({
      "fulfil-order.saga.ts": sagaSource({
        steps: "[reserveStock]",
        onFailed: handler === "onFailed" ? body : "",
      }),
      "steps/reserve-stock.step.ts": stepSource({
        name: "reserveStock",
        run: handler === "run" ? body : "",
        undo: handler === "undo" ? body : "",
      }),
    });

    expect(diagnostics.map((diagnostic) => diagnostic.rule)).toEqual([rule]);
  });

  it("keeps decisions out of waitFor and initialState", () => {
    const diagnostics = check({
      "fulfil-order.saga.ts": sagaSource({
        steps: "[reserveStock]",
        initialId: 'orderId ? orderId : "none"',
      }),
      "steps/reserve-stock.step.ts": stepSource({
        name: "reserveStock",
        wait: `waitFor: (when) => [
          when(OrderShipped, {
            id: ({ orderId }) => orderId,
            run: ({ event, ok }) => (event.payload.orderId ? ok() : ok({})),
          }),
        ],
        timeout: { hours: 1 },`,
      }),
    });

    expect(diagnostics.map(({ rule, message }) => `${rule}: ${message}`)).toEqual([
      "thin-run: Conditional expressions are not allowed inside waitFor().",
      "thin-run: Conditional expressions are not allowed inside initialState().",
    ]);
  });

  it("allows undo to skip something that does not exist", () => {
    const diagnostics = check({
      "fulfil-order.saga.ts": sagaSource({ steps: "[reserveStock]" }),
      "steps/reserve-stock.step.ts": stepSource({
        name: "reserveStock",
        undo: `const result = order.cancel();
          if (!result.ok) return;
          await uses.orders.save(order);`,
      }),
    });

    expect(diagnostics).toEqual([]);
  });

  /** Paths are relative to the folder of the saga. */
  function check(files: Record<string, string>) {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-saga-rules-"));
    tempDirs.push(projectDir);
    const sagaDir = join(projectDir, SAGA_DIR);
    const allFiles = {
      ...files,
      "fulfil-order.state.ts": `
        import { t } from "fuchsiajs";
        export const OrderState = t.object({ id: t.string() });`,
      "../../events.ts": 'export { OrderPlaced, OrderShipped } from "./domain/order";',
      "../../domain/order.ts": `
        import { aggregate, event, t } from "fuchsiajs";
        export const OrderPlaced = event("OrderPlaced", t.object({ orderId: t.string() }));
        export const OrderShipped = event("OrderShipped", t.object({ orderId: t.string() }));
        export const Order = aggregate("Order", {
          state: t.object({ id: t.string() }),
          errors: { alreadyCancelled: t.void() },
          actions: { cancel: ({ fail }) => fail.alreadyCancelled() },
        });`,
      "../../ports/order-repository.ts": `
        import { repository } from "fuchsiajs";
        import { Order } from "../domain/order";
        export const OrderRepository = repository(Order);`,
    };
    for (const [path, content] of Object.entries(allFiles)) {
      mkdirSync(dirname(join(sagaDir, path)), { recursive: true });
      writeFileSync(join(sagaDir, path), content, "utf8");
    }
    writeFileSync(
      join(projectDir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          strict: true,
          skipLibCheck: true,
          paths: { ...ImportAliases.tsconfigPaths, fuchsiajs: [CORE_ENTRY] },
        },
        include: ["src"],
      }),
      "utf8",
    );
    return checkProject(projectDir, { typeCheck: false }).map((diagnostic) => ({
      ...diagnostic,
      file: relative(sagaDir, diagnostic.file),
    }));
  }

  function sagaSource({
    steps,
    from = "./steps",
    initialId = "orderId",
    onFailed = "",
  }: {
    readonly steps: string;
    readonly from?: string;
    readonly initialId?: string;
    readonly onFailed?: string;
  }): string {
    return `
      import { saga, step } from "fuchsiajs";
      import { Order } from "@/ordering/domain/order";
      import { OrderPlaced } from "@/ordering/events";
      import { OrderRepository } from "@/ordering/ports/order-repository";
      import { OrderState } from "./fulfil-order.state";
      import { reserveStock } from "${from}/reserve-stock.step";
      const inlineStep = step("inlineStep", {
        state: OrderState, errors: {}, uses: {}, run: ({ ok }) => ok(), undo: "none",
      });
      const allSteps = [inlineStep] as const;
      export const fulfilOrder = saga({
        on: OrderPlaced,
        state: OrderState,
        initialState: ({ orderId }) => ({ id: ${initialId} }),
        steps: ${steps},
        uses: { orders: OrderRepository },
        async onFailed({ state, uses }) {
          const order = Order.create({ id: state.id });
          ${onFailed}
        },
        examples: [
          { name: "ends", start: { orderId: "ord_1" }, expect: { state: { id: "ord_1" } } },
        ],
      });`;
  }

  function stepSource({
    name,
    stateFrom = "../fulfil-order.state",
    run = "",
    undo = "",
    wait = "",
  }: {
    readonly name: string;
    readonly stateFrom?: string;
    readonly run?: string;
    readonly undo?: string;
    readonly wait?: string;
  }): string {
    return `
      import { step } from "fuchsiajs";
      import { Order } from "@/ordering/domain/order";
      import { OrderShipped } from "@/ordering/events";
      import { OrderRepository } from "@/ordering/ports/order-repository";
      import { OrderState } from "${stateFrom}";
      export const ${name} = step("${name}", {
        state: OrderState,
        errors: {},
        uses: { orders: OrderRepository },
        async run({ state, uses, ok }) {
          const order = Order.create({ id: state.id });
          ${run}
          return ok();
        },
        ${wait}
        async undo({ state, uses }) {
          const order = Order.create({ id: state.id });
          ${undo}
        },
      });`;
  }
});
