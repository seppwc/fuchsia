import { describe, expect, it } from "vitest";
import {
  adapter,
  app,
  readPort,
  type IdempotencyStore,
  type OutboxStore,
  type TransactionPort,
} from "../index";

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

  it("rejects a port that has two adapters", () => {
    const Clock = readPort<{ now(): number }>("Clock");
    const clock = adapter(Clock, { now: () => 1 });

    expect(() => app({ contexts: {}, adapters: [clock, clock] })).toThrow(
      'Port "Clock" has more than one adapter.',
    );
  });
});
