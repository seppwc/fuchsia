import { describe, expect, it } from "vitest";
import {
  adapter,
  aggregate,
  app,
  command,
  createCookieSession,
  createRequestHandler,
  event,
  policy,
  repository,
  serve,
  t,
  type HttpRequest,
  type OutboxStore,
} from "../../index";

const OrderPlaced = event("OrderPlaced", t.object({ orderId: t.string() }));

const Order = aggregate("Order", {
  state: t.object({ id: t.string() }),
  errors: {},
  actions: {
    place({ state, emit }) {
      emit(OrderPlaced.create({ orderId: state.id }));
      return state;
    },
  },
});

const OrderRepository = repository(Order);

const orderRepository = adapter(OrderRepository, {
  get: async () => null,
  save: async () => undefined,
});

const placeOrder = command({
  access: "public",
  input: t.object({ id: t.string() }),
  output: t.object({ id: t.string() }),
  errors: {},
  uses: { orders: OrderRepository },
  async run({ input, uses, ok }) {
    const order = Order.create({ id: input.id });
    order.place();
    await uses.orders.save(order);
    return ok({ id: input.id });
  },
  examples: [{ name: "rejects", input: {} as never, expect: { error: "invalidInput" } }],
});

const operations = { "orders.placeOrder": placeOrder };
const adapters = [orderRepository];

describe("createRequestHandler", () => {
  it("handles a request whose body has already been read", async () => {
    const handle = await createRequestHandler(app({ contexts: { operations }, adapters }));

    const response = await handle(postOrder('{"id":"ord_1"}'));

    expect(response.status).toBe(200);
    expect(response.body).toBe('{"ok":true,"data":{"id":"ord_1"}}');
  });

  it("refuses a body that has already been read and is too large", async () => {
    const shop = app({ contexts: { operations }, adapters, maxBodyBytes: 5 });
    const handle = await createRequestHandler(shop);

    const response = await handle(postOrder('{"id":"ord_1"}'));

    expect(response.status).toBe(413);
  });

  it("handles part of an app whose sign-in and error page are elsewhere", async () => {
    const shop = app({
      contexts: {},
      adapters,
      session: createCookieSession({ secret: "secret" }),
      sessionCommands: { signIn: "accounts.signIn" },
      errorPage: "site.error",
    });
    const handle = await createRequestHandler(shop, { operations, policies: {} });

    const response = await handle(postOrder('{"id":"ord_1"}'));

    expect(response.status).toBe(200);
  });

  it.each([
    { options: { sessionCommands: { signIn: "accounts.signIn" } }, missing: "accounts.signIn" },
    { options: { errorPage: "site.error" }, missing: "site.error" },
  ])("rejects a complete app without the $missing it names", async ({ options, missing }) => {
    const session = createCookieSession({ secret: "secret" });
    const shop = app({ contexts: {}, session, ...options });

    await expect(createRequestHandler(shop)).rejects.toThrow(missing);
  });

  it("stores events in the outbox, and leaves running their policies to a relay", async () => {
    const stored: string[] = [];
    let policyRuns = 0;
    const store = {
      add: async (deliveries) => void stored.push(...deliveries.map((delivery) => delivery.policy)),
    } as Partial<OutboxStore> as OutboxStore;
    const sendReceipt = policy({ on: OrderPlaced, uses: {}, run: () => void policyRuns++ });
    const shop = app({
      contexts: { operations, policies: { "mail.sendReceipt": sendReceipt } },
      adapters,
      transaction: { run: (fn) => fn(undefined) },
      outbox: { store },
    });
    const handle = await createRequestHandler(shop);

    await handle(postOrder('{"id":"ord_1"}'));

    expect(stored).toEqual(["mail.sendReceipt"]);
    expect(policyRuns).toBe(0);
  });

  function postOrder(body: string): HttpRequest {
    return {
      method: "POST",
      target: "/rpc/orders.placeOrder",
      headers: { "content-type": "application/json" },
      body: Buffer.from(body),
    };
  }
});

describe("serve", () => {
  it("reads an app's contexts from a file URL", async () => {
    const shop = app({ contexts: new URL("./missing-contexts", import.meta.url) });

    await expect(serve(shop, { port: 0 })).rejects.toThrow(/missing-contexts" does not exist/);
  });
});
