import { describe, expect, it } from "vitest";
import { readPort, writePort } from "../application/ports/ports";
import { repository } from "../application/ports/repository";
import { subscriber } from "../application/subscribers/subscriber";
import { aggregate } from "../domain/aggregates/aggregate";
import { event } from "../domain/events/event";
import { t } from "../schema/t";
import { runExamples, type ExampleRunnable } from "./run-examples";

const OrderPlaced = event("OrderPlaced", t.object({ orderId: t.string() }));
const ShipmentPlanned = event("ShipmentPlanned", t.object({ id: t.string() }));

const Shipment = aggregate("Shipment", {
  state: t.object({ id: t.string(), planned: t.boolean() }),
  errors: {},
  actions: {
    plan({ state, emit }) {
      emit(ShipmentPlanned.create({ id: state.id }));
      return { ...state, planned: true };
    },
  },
});

const Mailer = writePort<{ send(to: string, orderId: string): Promise<{ accepted: boolean }> }>(
  "Mailer",
);
const Addresses = readPort<{ find(orderId: string): Promise<string | null> }>("Addresses");

describe("subscriber examples", () => {
  it("passes when a write port is called as expected", async () => {
    const sendReceipt = createSendReceipt([["a@example.com", "o1"]]);

    const result = await runExamples({ sendReceipt });

    expect(result).toMatchObject({ ok: true, total: 1, passed: 1 });
  });

  it("fails when a write port is called with something else", async () => {
    const sendReceipt = createSendReceipt([["b@example.com", "o1"]]);

    expect(await findProblem(sendReceipt)).toBe(
      'Example "sends" on "handler" expected calls of mailer.send [["b@example.com","o1"]], but got [["a@example.com","o1"]].',
    );
  });

  it("fails when a write port is called and no call is expected", async () => {
    const sendReceipt = createSendReceipt();

    expect(await findProblem(sendReceipt)).toContain('called unstubbed method "mailer.send"');
  });

  it("fails when an expected call does not happen", async () => {
    const ignoreOrder = subscriber({
      on: OrderPlaced,
      uses: { mailer: Mailer },
      run: () => undefined,
      examples: [
        {
          name: "sends",
          event: { orderId: "o1" },
          expect: { calls: { mailer: { send: [["a@example.com", "o1"]] } } },
        },
      ],
    });

    expect(await findProblem(ignoreOrder)).toContain("but got []");
  });

  it("passes when the saved state and its events are as expected", async () => {
    const planShipment = createPlanShipment({
      saved: { id: "o1", planned: true },
      events: [ShipmentPlanned.create({ id: "o1" })],
    });

    expect(await findProblem(planShipment)).toBeUndefined();
  });

  it.each([
    [{}, "must declare expect.saved"],
    [{ saved: null }, "expected saved state null"],
    [{ saved: { id: "o1", planned: true } }, "expected events []"],
  ])("fails when a save is described as %j", async (expected, problem) => {
    const planShipment = createPlanShipment(expected);

    expect(await findProblem(planShipment)).toContain(problem);
  });

  it("fails for a payload that is not of the event", async () => {
    const ignoreOrder = subscriber({
      on: OrderPlaced,
      uses: {},
      run: () => undefined,
      examples: [{ name: "breaks", event: { orderId: 5 as never }, expect: {} }],
    });

    expect(await findProblem(ignoreOrder)).toContain("threw: Invalid OrderPlaced event");
  });

  it("gives write ports a result, and run() a fixed idempotency key", async () => {
    const received: unknown[] = [];
    const recordReceipt = subscriber({
      on: OrderPlaced,
      uses: { mailer: Mailer },
      async run({ uses, idempotencyKey }) {
        received.push(await uses.mailer.send("a@example.com", idempotencyKey));
      },
      examples: [
        {
          name: "sends",
          event: { orderId: "o1" },
          given: { mailer: { send: { accepted: true } } },
          expect: { calls: { mailer: { send: [["a@example.com", "example"]] } } },
        },
      ],
    });

    expect(await findProblem(recordReceipt)).toBeUndefined();
    expect(received).toEqual([{ accepted: true }]);
  });

  it("only accepts calls that the ports in uses have", () => {
    const uses = { addresses: Addresses, mailer: Mailer, shipments: repository(Shipment) };
    const example = { name: "sends", event: { orderId: "o1" } };
    const run = () => undefined;

    // @ts-expect-error send() takes strings
    subscriber({ on: OrderPlaced, uses, run, examples: [{ ...example, expect: { calls: { mailer: { send: [[1, 2]] } } } }] });
    // @ts-expect-error a read port has no effect to expect
    subscriber({ on: OrderPlaced, uses, run, examples: [{ ...example, expect: { calls: { addresses: { find: [["o1"]] } } } }] });
    // @ts-expect-error saves are in expect.saved
    subscriber({ on: OrderPlaced, uses, run, examples: [{ ...example, expect: { calls: { shipments: { save: [] } } } }] });
  });

  function createSendReceipt(expectedSends?: readonly (readonly [string, string])[]) {
    return subscriber({
      on: OrderPlaced,
      uses: { mailer: Mailer, addresses: Addresses },
      async run({ event: { payload }, uses }) {
        const address = await uses.addresses.find(payload.orderId);
        if (!address) return;
        await uses.mailer.send(address, payload.orderId);
      },
      examples: [
        {
          name: "sends",
          event: { orderId: "o1" },
          given: { addresses: { find: "a@example.com" } },
          expect: expectedSends ? { calls: { mailer: { send: expectedSends } } } : {},
        },
      ],
    });
  }

  function createPlanShipment(
    expected: NonNullable<Parameters<typeof subscriber>[0]["examples"]>[number]["expect"],
  ) {
    return subscriber({
      on: OrderPlaced,
      uses: { shipments: repository(Shipment) },
      async run({ event: { payload }, uses }) {
        const shipment = Shipment.create({ id: payload.orderId, planned: false });
        shipment.plan();
        await uses.shipments.save(shipment);
      },
      examples: [{ name: "plans", event: { orderId: "o1" }, expect: expected as never }],
    });
  }

  async function findProblem(handler: ExampleRunnable): Promise<string | undefined> {
    const { failures } = await runExamples({ handler });
    return failures[0]?.message;
  }
});
