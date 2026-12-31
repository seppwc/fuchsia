import { describe, expect, it } from "vitest";
import {
  adapter,
  aggregate,
  command,
  event,
  guard,
  page,
  query,
  readPort,
  repository,
  subscriber,
  t,
  writePort,
  type AdapterContext,
  type EntryPointCall,
} from "../../index";
import { OperationExecutor, PageExecutor, SubscriberDispatcher } from "../../runtime/index";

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
const Prices = readPort<{ of(orderId: string): string }>("Prices");
const AuditLog = writePort<{ add(entry: string): void }>("AuditLog");

const placeOrder = command({
  access: "public",
  schema: {
    input: t.object({}),
    output: t.object({}),
    errors: {},
  },
  uses: { orders: OrderRepository, prices: Prices, auditLog: AuditLog },
  async run({ uses, ok }) {
    const order = (await uses.orders.get("ord_1")) ?? Order.create({ id: "ord_1" });
    order.place();
    uses.prices.of("ord_1");
    uses.auditLog.add("placed");
    await uses.orders.save(order);
    return ok({});
  },
  examples: [{ name: "invalid", input: [] as never, expect: { error: "invalidInput" } }],
});

describe("adapter context", () => {
  it("passes the transaction to every method that a command calls", async () => {
    const received: Record<string, unknown> = {};
    const executor = new OperationExecutor({
      operations: { "orders.place": placeOrder },
      transaction: { run: (fn) => fn("tx_1") },
      adapters: recordingAdapters((method, { tx }) => (received[method] = tx)),
    });

    await executor.execute({ name: "orders.place", input: {} });

    expect(received).toEqual({ get: "tx_1", save: "tx_1", of: "tx_1", add: "tx_1" });
  });

  it("gives queries and their guards no transaction", async () => {
    const received: unknown[] = [];
    const showPrice = query({
      access: guard({
        access: "public",
        input: t.object({}),
        uses: { prices: Prices },
        check: ({ uses }) => uses.prices.of("ord_1"),
      }),
      schema: {
        input: t.object({}),
        output: t.string(),
        errors: {},
      },
      uses: { prices: Prices },
      run: ({ uses, ok }) => ok(uses.prices.of("ord_1")),
      examples: [{ name: "invalid", input: [] as never, expect: { error: "invalidInput" } }],
    });
    const executor = new OperationExecutor({
      operations: { "orders.showPrice": showPrice },
      transaction: { run: (fn) => fn("tx_1") },
      adapters: recordingAdapters((_method, { tx }) => received.push(tx)),
    });

    await executor.execute({ name: "orders.showPrice", input: {} });

    expect(received).toEqual([undefined, undefined]);
  });

  it("tells a page which request it is for", async () => {
    let received: AdapterContext | undefined;
    const pricePage = page({
      access: "public",
      input: t.object({}),
      data: t.string(),
      errors: {},
      uses: { prices: Prices },
      load: ({ uses, ok }) => ok(uses.prices.of("ord_1")),
      view: (price) => price,
      examples: [{ name: "invalid", input: [] as never, expect: { error: "invalidInput" } }],
    });
    const { signal } = new AbortController();
    const executor = new PageExecutor({
      pages: { "orders.price": pricePage },
      renderer: { render: (view: string) => view },
      adapters: recordingAdapters((_method, context) => (received = context)),
    });

    await executor.execute({ name: "orders.price", input: {}, requestId: "req_1", signal });

    expect(received).toEqual({ requestId: "req_1", signal, tx: undefined });
  });

  it("lets an adapter wrap another one with the same context", async () => {
    const received: unknown[] = [];
    const [repositoryAdapter, prices, auditLog] = recordingAdapters((method, { tx }) =>
      received.push([method, tx]),
    );
    const roundedPrices = adapter(Prices, (context) => ({
      of: (orderId) => Number(prices.implement(context).of(orderId)).toFixed(0),
    }));
    const executor = new OperationExecutor({
      operations: { "orders.place": placeOrder },
      transaction: { run: (fn) => fn("tx_1") },
      adapters: [repositoryAdapter, roundedPrices, auditLog],
    });

    await executor.execute({ name: "orders.place", input: {} });

    expect(received).toContainEqual(["of", "tx_1"]);
  });

  it("gives an adapter, authenticate, and onError the same new request ID", async () => {
    const requestIds: unknown[] = [];
    const record = ({ requestId }: Partial<EntryPointCall>) => requestIds.push(requestId);
    const executor = new OperationExecutor({
      operations: { "orders.place": placeOrder },
      authenticate: (call) => (record(call), null),
      onError: (_error, call) => record(call),
      adapters: recordingAdapters((method, context) => {
        if (method === "save") {
          record(context);
          throw new Error("disk is full");
        }
      }),
    });

    await executor.execute({ name: "orders.place", input: {} });

    expect(requestIds).toEqual([expect.stringMatching(/^[\w-]{36}$/), requestIds[0], requestIds[0]]);
  });

  it("does not abort subscribers when the client of the command disconnects", async () => {
    const client = new AbortController();
    let received: AdapterContext | undefined;
    const audit = subscriber({
      on: OrderPlaced,
      uses: { auditLog: AuditLog },
      run: ({ uses }) => uses.auditLog.add("received"),
    });
    const adapters = recordingAdapters((_method, context) => (received = context));
    const executor = new OperationExecutor({
      operations: { "orders.place": placeOrder },
      eventDispatcher: new SubscriberDispatcher({ subscribers: { "audit.add": audit }, adapters }),
      adapters,
    });
    client.abort();

    await executor.execute({
      name: "orders.place",
      input: {},
      requestId: "req_1",
      signal: client.signal,
    });

    expect(received?.requestId).toBe("req_1");
    expect(received?.signal.aborted).toBe(false);
  });

  function recordingAdapters(record: (method: string, context: AdapterContext) => unknown) {
    return [
      adapter(OrderRepository, (context) => ({
        get: async () => (record("get", context), null),
        save: async () => void record("save", context),
      })),
      adapter(Prices, (context) => ({ of: () => (record("of", context), "9.99") })),
      adapter(AuditLog, (context) => ({ add: () => void record("add", context) })),
    ] as const;
  }
});
