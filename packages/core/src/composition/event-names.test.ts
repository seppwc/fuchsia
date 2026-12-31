import { describe, expect, it } from "vitest";
import {
  app,
  contract,
  createRequestHandler,
  event,
  subscriber,
  t,
} from "../index";
import type { AppContexts } from "./app";

describe("event names", () => {
  it("does not start when a subscriber would receive another event with the same name", async () => {
    const OrderEvent = event("Cancelled", t.object({ orderId: t.string() }));
    const InvoiceEvent = event("Cancelled", t.object({ invoiceNumber: t.int() }));
    const contexts = {
      contracts: { ordering: contract("ordering", { events: { Cancelled: OrderEvent } }) },
      subscribers: { "billing.reverseLedger": listenTo(InvoiceEvent) },
    };

    await expect(start(contexts)).rejects.toThrow(
      'Two different events are named "Cancelled": the one of contract "ordering", and the one of subscriber "billing.reverseLedger".',
    );
  });

  it("starts when several subscribers react to the same event", async () => {
    const Cancelled = event("Cancelled", t.object({ orderId: t.string() }));
    const contexts = {
      contracts: { ordering: contract("ordering", { events: { Cancelled } }) },
      subscribers: { "billing.refund": listenTo(Cancelled), "mail.apologize": listenTo(Cancelled) },
    };

    await expect(start(contexts)).resolves.toBeTypeOf("function");
  });

  function listenTo(on: Parameters<typeof subscriber>[0]["on"]) {
    return subscriber({ on, uses: {}, run: () => undefined });
  }

  function start(contexts: AppContexts) {
    return createRequestHandler(app({ contexts }));
  }
});
