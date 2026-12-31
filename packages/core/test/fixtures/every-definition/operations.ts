import {
  app,
  command,
  contextPackage,
  contract,
  createCookieSession,
  createRequestHandler,
  page,
  query,
  runExamples,
  saga,
  serve,
  step,
  subscriber,
  t,
} from "fuchsiajs";
import { Order, OrderFactory, Placed } from "./domain.ts";
import { canSee, Clock, findSchema, Mail, Ordering, Orders, roles } from "./ports.ts";
export const place = command({
  access: roles.any("staff"),
  schema: {
    input: t.object({ id: t.id("order") }),
    output: t.object({ status: t.string() }),
    errors: { ...Order.errors.pick("empty", "already"), missing: t.void() },
  },
  uses: { orders: Orders, clock: Clock, mail: Mail },
  async run({ input, uses, ok, fail }) {
    const order = await uses.orders.get(input.id);
    if (!order) return fail.missing();
    const placed = order.place(uses.clock.now());
    if (!placed.ok) return placed;
    await uses.orders.save(order);
    return ok({ status: order.state.status });
  },
  examples: [],
});
export const start = command({
  access: "public",
  schema: {
    input: t.object({}),
    output: t.object({}),
    errors: OrderFactory.errors.pick("noLines"),
  },
  uses: {},
  run: async ({ ok }) => ok({}),
  examples: [],
});
export const find = query({
  access: canSee,
  schema: findSchema,
  uses: { clock: Clock },
  run: async ({ ok, resource }) => ok({ found: resource.lines.length > 0 }),
  examples: [],
});
export const findInside = query({
  access: "internal",
  schema: findSchema,
  uses: {},
  run: async ({ ok }) => ok({ found: true }),
  examples: [],
});
export const orderPage = page({
  access: canSee,
  input: t.object({ id: t.id("order") }),
  data: t.object({ title: t.string() }),
  errors: { gone: t.void() },
  uses: { clock: Clock },
  load: ({ ok, resource }) => ok({ title: resource.status }),
  template: "./a.html",
  examples: [],
});
export const viewPage = page({
  access: "public",
  input: t.object({}),
  data: t.object({ title: t.string() }),
  errors: {},
  uses: {},
  load: ({ ok }) => ok({ title: "x" }),
  view: ({ title }) => title,
  examples: [],
});
export const tell = subscriber({
  on: Placed,
  uses: { mail: Mail, orders: Orders },
  run: async ({ event, uses }) => {
    await uses.mail.send(event.payload.orderId);
  },
});
export const PayState = t.object({ id: t.string(), paid: t.boolean() });
export const pay = step("pay", {
  state: PayState,
  errors: { refused: t.void() },
  uses: { mail: Mail },
  run: async ({ state, ok, uses }) => {
    await uses.mail.send(state.id);
    return ok();
  },
  waitFor: (when) => [
    when(Placed, { id: ({ orderId }) => orderId, run: ({ ok }) => ok({ paid: true }) }),
  ],
  timeout: { hours: 1 },
  undo: ({ uses, state }) => uses.mail.send(state.id),
});
export const paying = saga({
  on: Placed,
  state: PayState,
  initialState: ({ orderId }) => ({ id: orderId, paid: false }),
  steps: [pay],
  uses: { mail: Mail },
  onFailed: ({ uses }) => uses.mail.send("x"),
  examples: [],
});
export const orderingPackage = contextPackage(Ordering, {
  context: new URL(".", import.meta.url),
  options: t.object({ days: t.int().min(0) }),
  requires: { orders: Orders },
  adapters: ({ options }) => (options.days ? [] : []),
});
export const Empty = contract("empty", { methods: {}, events: {} });
export const session = createCookieSession({ secret: "x".repeat(32) });
export const shop = app({ contexts: { operations: { "ordering.place": place } }, session });
export const handler = createRequestHandler(shop);
export const startServer = () => serve(shop);
export const checkExamples = () => runExamples({ "ordering.place": place });
export const schemas = {
  text: t.string().min(1),
  count: t.int().max(2),
  rate: t.number(),
  note: t.optional(t.string()),
  counts: t.record(t.int()),
  kind: t.literal("x"),
  either: t.union([t.string(), t.int()]),
  choice: t.discriminatedUnion("kind", [
    t.object({ kind: t.literal("a") }),
    t.object({ kind: t.literal("b"), count: t.int() }),
  ]),
  dates: t.array(t.date()),
  parsed: t.string().parse("x"),
  description: t.string().toIr(),
};
