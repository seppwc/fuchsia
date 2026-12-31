import {
  adapter,
  contract,
  defineRoles,
  guard,
  readPort,
  repository,
  writePort,
  t,
} from "fuchsiajs";
import { Order, Placed } from "./domain.ts";
export const roles = defineRoles("customer", "staff");
export const anyone = roles.any("customer", "staff");
export const Orders = repository(Order);
export const OrdersGet = Orders.pick("get");
export const OrdersSave = Orders.pick("save");
export const Clock = readPort<{
  now(): Date;
  zone(name: string): Promise<{ offset: number } | null>;
}>("Clock");
export const Mail = writePort<{ send(to: string): Promise<void> }>("Mail");
export const MailSend = Mail.pick("send");
export const findSchema = {
  input: t.object({ id: t.id("order") }),
  output: t.object({ found: t.boolean() }),
  errors: { missing: t.void() },
};
export const Ordering = contract("ordering", { methods: { find: findSchema }, events: { Placed } });
export const clock = adapter(Clock, { now: () => new Date(), zone: async () => null });
export const mail = adapter(Mail, ({ signal }) => ({
  async send() {
    signal.throwIfAborted();
  },
}));
export const orders = adapter(Orders, ({ tx }) => ({
  get: async () => (tx ? null : null),
  save: async () => undefined,
}));
export const remoteClock = adapter(
  Clock,
  { uses: { ordering: Ordering.pick("find") } },
  ({ uses }) => ({
    now: () => new Date(),
    async zone() {
      const found = await uses.ordering.find({ id: "x" as never });
      return found.ok ? { offset: 1 } : null;
    },
  }),
);
export const OrderLookup = readPort<{
  find(id: string): Promise<{ id: string; status: string; lines: readonly string[] } | null>;
}>("OrderLookup");
export const canSee = guard({
  access: anyone,
  input: t.object({ id: t.id("order") }),
  uses: { orders: OrderLookup },
  async check({ input, uses, deny }) {
    return (await uses.orders.find(input.id)) ?? deny.notFound();
  },
});
