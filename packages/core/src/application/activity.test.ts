import { AsyncLocalStorage } from "node:async_hooks";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  adapter,
  aggregate,
  app,
  command,
  createRequestHandler,
  event,
  page,
  readPort,
  repository,
  subscriber,
  t,
  type AppOptions,
} from "../index";
import type { Activity, ActivityResult, Tracing } from "../runtime/index";

const OrderPlaced = event("OrderPlaced", t.object({ id: t.string() }));
const Order = aggregate("Order", {
  state: t.object({ id: t.string() }),
  errors: {},
  actions: {
    place({ state, emit }) {
      emit(OrderPlaced.create({ id: state.id }));
      return state;
    },
  },
});
const Orders = repository(Order);
const Stock = readPort<{ check(): Promise<void> }>("Stock");

describe("tracing", () => {
  it("reports a command and the subscribers inside it", async () => {
    const { finished, tracing } = recordActivities();

    const response = await placeOrder("ord_1", { tracing });

    expect(response.status).toBe(200);
    expect(finished).toEqual([
      {
        activity: {
          kind: "subscriber",
          name: "mail.sendReceipt",
          requestId: "req_1",
          event: "OrderPlaced",
        },
        result: { outcome: "ok", durationMs: expect.any(Number) },
      },
      {
        activity: {
          kind: "operation",
          name: "orders.placeOrder",
          requestId: "req_1",
          headers: { "x-request-id": "req_1" },
        },
        result: { outcome: "ok", durationMs: expect.any(Number) },
      },
    ]);
  });

  it.each([
    { id: "sold-out", outcome: "soldOut", status: 422, thrown: undefined },
    { id: 1, outcome: "invalidInput", status: 400, thrown: undefined },
    { id: "broken", outcome: "internal", status: 500, thrown: new Error("disk full") },
  ])("reports the outcome $outcome of a failed command", async ({ id, outcome, status, thrown }) => {
    const { finished, tracing } = recordActivities();
    const reported: unknown[] = [];

    const response = await placeOrder(id, { tracing, onError: (error) => reported.push(error) });

    expect(response.status).toBe(status);
    expect(finished.map(({ result }) => [result.outcome, result.thrown])).toEqual([
      [outcome, thrown],
    ]);
    expect(reported).toEqual(thrown ? [thrown] : []);
  });

  it("reports pages", async () => {
    const { finished, tracing } = recordActivities();

    await request("GET", "/", { tracing });

    expect(finished).toMatchObject([
      { activity: { kind: "page", name: "index" }, result: { outcome: "ok" } },
    ]);
  });

  it("measures how long the work takes", async () => {
    const { finished, tracing } = recordActivities();
    const slowStock = adapter(Stock, {
      check: () => new Promise((resolve) => setTimeout(resolve, 30)),
    });

    await placeOrder("ord_1", { tracing }, slowStock);

    const { durationMs } = finished.at(-1)!.result;
    expect(durationMs).toBeGreaterThan(25);
    expect(durationMs).toBeLessThan(1_000);
  });

  it("passes async context on to adapters, so that a tracer can link what they do", async () => {
    const currentActivity = new AsyncLocalStorage<string>();
    const seenByAdapter: unknown[] = [];
    const stock = adapter(Stock, {
      check: async () => void seenByAdapter.push(currentActivity.getStore()),
    });
    const tracing: Tracing = ({ name }, run) =>
      currentActivity.run(name, async () => void (await run()));

    await placeOrder("ord_1", { tracing }, stock);

    expect(seenByAdapter).toEqual(["orders.placeOrder"]);
  });

  it.each<{ behaviour: string; tracing: Tracing; errors: number }>([
    { behaviour: "does not call run", tracing: () => undefined, errors: 0 },
    {
      behaviour: "calls run twice",
      tracing: async (_activity, run) => void (await Promise.all([run(), run()])),
      errors: 0,
    },
    {
      behaviour: "throws before the work",
      tracing: () => {
        throw new Error("tracing is broken");
      },
      errors: 2,
    },
    {
      behaviour: "throws after the work",
      tracing: async (_activity, run) => {
        await run();
        throw new Error("tracing is broken");
      },
      errors: 2,
    },
  ])("runs the work once when the tracing $behaviour", async ({ tracing, errors }) => {
    const checks: string[] = [];
    const reported: unknown[] = [];
    const stock = adapter(Stock, { check: async () => void checks.push("checked") });

    const response = await placeOrder(
      "ord_1",
      { tracing, onError: (error) => reported.push(error) },
      stock,
    );

    expect(response.status).toBe(200);
    expect(checks).toEqual(["checked"]);
    expect(reported).toHaveLength(errors);
  });

  function recordActivities() {
    const finished: { activity: Activity; result: ActivityResult }[] = [];
    const tracing: Tracing = async (activity, run) => {
      finished.push({ activity, result: await run() });
    };
    return { finished, tracing };
  }
});

describe("onActivity", () => {
  it("receives what ran, after it finished", async () => {
    const activities: unknown[] = [];

    await placeOrder("ord_1", { onActivity: (activity) => void activities.push(activity) });

    const durationMs = expect.any(Number);
    expect(activities).toEqual([
      {
        kind: "subscriber",
        name: "mail.sendReceipt",
        requestId: "req_1",
        event: "OrderPlaced",
        outcome: "ok",
        durationMs,
      },
      {
        kind: "operation",
        name: "orders.placeOrder",
        requestId: "req_1",
        headers: { "x-request-id": "req_1" },
        outcome: "ok",
        durationMs,
      },
    ]);
  });

  it("receives what was thrown", async () => {
    const activities: unknown[] = [];

    await placeOrder("broken", {
      onActivity: ({ outcome, thrown }) => void activities.push([outcome, thrown]),
      onError: () => undefined,
    });

    expect(activities).toEqual([["internal", new Error("disk full")]]);
  });

  it("runs while tracing is still active, so that a log can contain the trace", async () => {
    const currentActivity = new AsyncLocalStorage<string>();
    const seen: unknown[] = [];

    await request("GET", "/", {
      tracing: ({ name }, run) => currentActivity.run(name, async () => void (await run())),
      onActivity: () => void seen.push(currentActivity.getStore()),
    });

    expect(seen).toEqual(["index"]);
  });

  it("is also called for what tracing leaves out", async () => {
    const names: string[] = [];

    await request("GET", "/", {
      tracing: () => undefined,
      onActivity: ({ name }) => void names.push(name),
    });

    expect(names).toEqual(["index"]);
  });

  it("does not hold up the response", async () => {
    const response = await request("GET", "/", { onActivity: () => new Promise(() => undefined) });

    expect(response.status).toBe(200);
  });

  it.each([
    {
      failure: "throws",
      onActivity: () => {
        throw new Error("log is full");
      },
    },
    { failure: "rejects", onActivity: () => Promise.reject(new Error("log is full")) },
  ])("reports it to onError when it $failure", async ({ onActivity }) => {
    const reported: unknown[] = [];

    const response = await request("GET", "/", {
      onActivity,
      onError: (error) => reported.push(error),
    });

    expect(response.status).toBe(200);
    expect(reported).toEqual([new Error("log is full")]);
  });
});

describe("errors without onError", () => {
  afterEach(() => void vi.restoreAllMocks());

  it("are written to stderr, without the input", async () => {
    const written = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await placeOrder("broken");

    expect(written.mock.calls).toEqual([
      ["[fuchsia] orders.placeOrder failed (request req_1):", new Error("disk full")],
    ]);
  });

  it("are only passed to onError if there is one", async () => {
    const written = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await placeOrder("broken", { onError: () => undefined });

    expect(written).not.toHaveBeenCalled();
  });
});

const inStock = adapter(Stock, { check: async () => undefined });

function placeOrder(id: unknown, options: Partial<AppOptions<string>> = {}, stock = inStock) {
  return request("POST", "/rpc/orders.placeOrder", options, JSON.stringify({ id }), stock);
}

async function request(
  method: string,
  target: string,
  options: Partial<AppOptions<string>>,
  body = "",
  stock = inStock,
) {
  const handle = await createRequestHandler(createApp(options, stock));
  return handle({ method, target, headers: { "x-request-id": "req_1" }, body: Buffer.from(body) });
}

function createApp(options: Partial<AppOptions<string>>, stock: typeof inStock) {
  const place = command({
    access: "public",
    schema: {
      input: t.object({ id: t.string() }),
      output: t.object({ id: t.string() }),
      errors: { soldOut: t.void() },
    },
    uses: { orders: Orders, stock: Stock },
    async run({ input, uses, ok, fail }) {
      if (input.id === "sold-out") return fail.soldOut();
      if (input.id === "broken") throw new Error("disk full");
      await uses.stock.check();
      const order = Order.create(input);
      order.place();
      await uses.orders.save(order);
      return ok(input);
    },
    examples: [{ name: "places", input: { id: "a" }, expect: { output: { id: "a" } } }],
  });
  const index = page({
    access: "public",
    input: t.object({}),
    data: t.object({}),
    errors: {},
    uses: {},
    load: ({ ok }) => ok({}),
    view: () => "home",
    examples: [{ name: "shows", input: {}, expect: { contains: "home" } }],
  });
  const sendReceipt = subscriber({ on: OrderPlaced, uses: {}, run: () => undefined });
  return app<string>({
    contexts: {
      operations: { "orders.placeOrder": place },
      subscribers: { "mail.sendReceipt": sendReceipt },
    },
    pages: { index },
    adapters: [adapter(Orders, { get: async () => null, save: async () => undefined }), stock],
    renderer: { render: (html) => html },
    ...options,
  });
}
