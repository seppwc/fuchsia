import { describe, expect, it } from "vitest";
import {
  adapter,
  aggregate,
  app,
  command,
  createRequestHandler,
  event,
  page,
  subscriber,
  repository,
  serve,
  t,
  type HttpRequest,
} from "../../index";
import type { OutboxStore } from "../../runtime/index";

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
  schema: {
    input: t.object({ id: t.string() }),
    output: t.object({ id: t.string() }),
    errors: {},
  },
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

  it.each([
    { parts: { contexts: ["orders"] }, served: [200, 404] },
    { parts: { operations: ["orders.placeOrder"] }, served: [200, 404] },
    {
      parts: { contexts: ["orders"], operations: ["ordersArchive.placeOrder"] },
      served: [200, 200],
    },
  ])("serves only $parts", async ({ parts, served }) => {
    const shop = app({
      contexts: { operations: { ...operations, "ordersArchive.placeOrder": placeOrder } },
      adapters,
    });
    const handle = await createRequestHandler(shop, parts);

    const order = await handle(postOrder('{"id":"ord_1"}'));
    const archived = await handle({
      ...postOrder('{"id":"ord_1"}'),
      target: "/rpc/ordersArchive.placeOrder",
    });

    expect([order.status, archived.status]).toEqual(served);
  });

  it("tells an operation and a page of the same name apart", async () => {
    const placeOrderPage = page({
      access: "public",
      input: t.object({}),
      data: t.object({}),
      errors: {},
      uses: {},
      load: ({ ok }) => ok({}),
      view: () => "<form></form>",
      examples: [{ name: "shows", input: {}, expect: { data: {} } }],
    });
    const shop = app({
      contexts: { operations, pages: { "orders.placeOrder": placeOrderPage } },
      adapters,
      renderer: { render: (html: string) => html },
    });
    const handle = await createRequestHandler(shop, { pages: ["orders.placeOrder"] });

    const shown = await handle({ ...postOrder(""), method: "GET", target: "/orders/place-order" });
    const order = await handle(postOrder('{"id":"ord_1"}'));

    expect([shown.status, order.status]).toEqual([200, 404]);
  });

  it.each([
    { parts: { contexts: ["order"] }, message: 'The app has no context "order" to serve.' },
    { parts: { operations: ["orders"] }, message: 'The app has no operation "orders" to serve.' },
    {
      parts: { pages: ["orders.placeOrder"] },
      message: 'The app has no page "orders.placeOrder" to serve.',
    },
  ])("rejects unknown parts: $message", async ({ parts, message }) => {
    const shop = app({ contexts: { operations }, adapters });

    await expect(createRequestHandler(shop, parts)).rejects.toThrow(message);
  });

  it("runs the subscribers of contexts that it does not serve", async () => {
    const receipts: string[] = [];
    const sendReceipt = subscriber({
      on: OrderPlaced,
      uses: {},
      run: ({ event: { payload } }) => void receipts.push(payload.orderId),
    });
    const shop = app({
      contexts: { operations, subscribers: { "mail.sendReceipt": sendReceipt } },
      adapters,
    });
    const handle = await createRequestHandler(shop, { contexts: ["orders"] });

    await handle(postOrder('{"id":"ord_1"}'));

    expect(receipts).toEqual(["ord_1"]);
  });

  it("shows the error page of a context that it does not serve", async () => {
    const error = page({
      access: "public",
      input: t.object({ status: t.int(), error: t.string() }),
      data: t.object({ status: t.int() }),
      errors: {},
      uses: {},
      load: ({ input, ok }) => ok({ status: input.status }),
      view: ({ status }) => `<h1>${status}</h1>`,
      examples: [
        { name: "shows", input: { status: 404, error: "x" }, expect: { data: { status: 404 } } },
      ],
    });
    const shop = app({
      contexts: { operations, pages: { "site.error": error } },
      adapters,
      errorPage: "site.error",
      renderer: { render: (html: string) => html },
    });
    const handle = await createRequestHandler(shop, { contexts: ["orders"] });

    const response = await handle({
      ...postOrder(""),
      method: "GET",
      target: "/site/error?status=200&error=x",
      headers: { accept: "text/html" },
    });

    expect(response).toMatchObject({ status: 404, body: "<h1>404</h1>" });
  });

  it("serves only the named site pages, next to the pages of a context", async () => {
    const empty = page({
      access: "public",
      input: t.object({}),
      data: t.object({}),
      errors: {},
      uses: {},
      load: ({ ok }) => ok({}),
      view: () => "",
      examples: [{ name: "loads", input: {}, expect: { data: {} } }],
    });
    const shop = app({
      contexts: { operations, pages: { "orders.list": empty } },
      pages: { index: empty, about: empty },
      adapters,
      renderer: { render: (html: string) => html },
    });
    const handle = await createRequestHandler(shop, { contexts: ["orders"], pages: ["index"] });

    const statuses = await Promise.all(
      ["/orders/list", "/", "/about"].map(async (target) => {
        const response = await handle({ ...postOrder(""), method: "GET", target });
        return response.status;
      }),
    );

    expect(statuses).toEqual([200, 200, 404]);
  });

  it("stores events in the outbox, and leaves running their subscribers to a relay", async () => {
    const stored: string[] = [];
    let subscriberRuns = 0;
    const store = {
      add: async (deliveries) => void stored.push(...deliveries.map((delivery) => delivery.subscriber)),
    } as Partial<OutboxStore> as OutboxStore;
    const sendReceipt = subscriber({ on: OrderPlaced, uses: {}, run: () => void subscriberRuns++ });
    const shop = app({
      contexts: { operations, subscribers: { "mail.sendReceipt": sendReceipt } },
      adapters,
      transaction: { run: (fn) => fn(undefined) },
      outbox: { store },
    });
    const handle = await createRequestHandler(shop);

    await handle(postOrder('{"id":"ord_1"}'));

    expect(stored).toEqual(["mail.sendReceipt"]);
    expect(subscriberRuns).toBe(0);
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
