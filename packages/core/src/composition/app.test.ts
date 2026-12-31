import { describe, expect, it } from "vitest";
import {
  adapter,
  app,
  createRequestHandler,
  readPort,
  type SagaDefinition,
  type TransactionPort,
} from "../index";
import type { IdempotencyStore, OutboxStore, SagaStore } from "../runtime/index";

describe("app", () => {
  it.each([
    { options: { outbox: { store: {} as OutboxStore } }, message: "outbox requires a transaction" },
    {
      options: {
        outbox: { store: {} as OutboxStore },
        transaction: {} as TransactionPort,
        eventDispatcher: { dispatch: () => undefined },
      },
      message: "either outbox or eventDispatcher",
    },
    { options: { sagas: { store: {} as SagaStore } }, message: "sagas requires an outbox" },
    {
      options: { idempotency: {} as IdempotencyStore },
      message: "idempotency requires a transaction",
    },
    {
      options: { sessionCommands: { signIn: "accounts.signIn" } },
      message: "sessionCommands requires a session",
    },
  ])("rejects options where $message", ({ options, message }) => {
    expect(() => app({ contexts: {}, ...options })).toThrow(message);
  });

  it("does not start with a saga that has no store", async () => {
    const contexts = { sagas: { "orders.fulfilOrder": {} as SagaDefinition } };

    await expect(createRequestHandler(app({ contexts }))).rejects.toThrow(
      'Saga "orders.fulfilOrder" requires the app options sagas and outbox',
    );
  });

  it("rejects a port that has two adapters", () => {
    const Clock = readPort<{ now(): number }>("Clock");
    const clock = adapter(Clock, { now: () => 1 });

    expect(() => app({ contexts: {}, adapters: [clock, clock] })).toThrow(
      'Port "Clock" has more than one adapter.',
    );
  });
});
