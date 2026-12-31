import type { SubscriberDelivery } from "fuchsiajs/runtime";
import { MongoClient } from "mongodb";
import { afterAll, afterEach, describe, expect, inject, it } from "vitest";
import { mongoOutbox, mongoTransaction } from "./index";

const LEASE_MS = 60_000;

describe("mongoOutbox()", () => {
  const client = new MongoClient(inject("mongoUrl"));
  const database = client.db("outbox_test");
  const outbox = mongoOutbox(database);
  const { run } = mongoTransaction(client);

  afterEach(async () => {
    await database.collection("fuchsia_outbox").deleteMany();
  });

  afterAll(() => client.close());

  it("claims deliveries in the order they were added, and each one once", async () => {
    await add(delivery("second_by_id"), delivery("first_by_id"));

    const claims = [
      await outbox.claim(LEASE_MS),
      await outbox.claim(LEASE_MS),
      await outbox.claim(LEASE_MS),
    ];

    expect(claims).toEqual([
      { ...delivery("second_by_id"), attempt: 1 },
      { ...delivery("first_by_id"), attempt: 1 },
      null,
    ]);
  });

  it("gives relays that claim at the same moment different deliveries", async () => {
    await add(delivery("a"), delivery("b"), delivery("c"));

    const claims = await Promise.all([
      outbox.claim(LEASE_MS),
      outbox.claim(LEASE_MS),
      outbox.claim(LEASE_MS),
    ]);

    expect(claims.map((claim) => claim?.id).sort()).toEqual(["a", "b", "c"]);
  });

  it("keeps field names and values that have a meaning in MongoDB", async () => {
    const event = {
      type: "$type",
      payload: { $set: { "a.b": "$$NOW" }, none: null },
    };
    await add({ ...delivery("first"), event });

    const claimed = await outbox.claim(LEASE_MS);

    expect(claimed?.event).toEqual(event);
  });

  it("discards deliveries when the transaction rolls back", async () => {
    const command = run(async (tx) => {
      await outbox.add([delivery("first")], tx);
      throw new Error("command failed");
    });

    await expect(command).rejects.toThrow("command failed");

    expect(await outbox.claim(LEASE_MS)).toBeNull();
  });

  it("hands out a delivery again when its lease has ended", async () => {
    await add(delivery("first"));
    await outbox.claim(0);

    const secondClaim = await outbox.claim(LEASE_MS);

    expect(secondClaim).toEqual({ ...delivery("first"), attempt: 2 });
  });

  it("removes a completed delivery", async () => {
    await add(delivery("first"));
    await outbox.claim(0);

    const completed = await run((tx) =>
      outbox.complete({ ...delivery("first"), attempt: 1 }, tx),
    );

    expect(completed).toBe(true);
    expect(await storedDeliveries()).toEqual([]);
  });

  it("ignores a relay whose claim has been taken over", async () => {
    await add(delivery("first"));
    await outbox.claim(0);
    await outbox.claim(LEASE_MS);
    const outdated = { ...delivery("first"), attempt: 1 };

    const completed = await run((tx) => outbox.complete(outdated, tx));
    await outbox.retry(outdated, 0, "outdated");
    await outbox.abandon(outdated, "outdated");

    expect(completed).toBe(false);
    expect(await outbox.claim(LEASE_MS)).toBeNull();
    expect(await storedDeliveries()).toEqual([
      { id: "first", lastError: null, abandoned: false },
    ]);
  });

  it.each([
    { delayMs: 0, claimed: { ...delivery("first"), attempt: 2 } },
    { delayMs: 60_000, claimed: null },
  ])(
    "makes a delivery due again after a delay of $delayMs ms",
    async ({ delayMs, claimed }) => {
      await add(delivery("first"));
      await outbox.claim(LEASE_MS);

      await outbox.retry(
        { ...delivery("first"), attempt: 1 },
        delayMs,
        "$timeout",
      );

      expect(await outbox.claim(LEASE_MS)).toEqual(claimed);
      expect(await storedDeliveries()).toEqual([
        { id: "first", lastError: "$timeout", abandoned: false },
      ]);
    },
  );

  it("does not hand out a delivery before its delay has passed", async () => {
    const later = { ...delivery("later"), delayMs: 60_000 };
    await run((tx) => outbox.add([later, delivery("now")], tx));

    const claims = [await outbox.claim(LEASE_MS), await outbox.claim(LEASE_MS)];

    expect(claims).toEqual([{ ...delivery("now"), attempt: 1 }, null]);
  });

  it("keeps an abandoned delivery, but never hands it out", async () => {
    await add(delivery("first"));
    await outbox.claim(0);

    await outbox.abandon({ ...delivery("first"), attempt: 1 }, "gone");

    expect(await outbox.claim(LEASE_MS)).toBeNull();
    expect(await storedDeliveries()).toEqual([
      { id: "first", lastError: "gone", abandoned: true },
    ]);
  });

  function delivery(id: string): SubscriberDelivery {
    return {
      id,
      subscriber: "notifications.alertAgents",
      event: { type: "TicketOpened", payload: { ticketId: "tkt_1" } },
      requestId: "req_1",
    };
  }

  async function add(...deliveries: SubscriberDelivery[]): Promise<void> {
    await run((tx) => outbox.add(deliveries, tx));
  }

  async function storedDeliveries(): Promise<readonly unknown[]> {
    const documents = await database
      .collection("fuchsia_outbox")
      .find()
      .toArray();
    return documents.map(({ _id, lastError, abandonedAt }) => ({
      id: _id,
      lastError,
      abandoned: abandonedAt instanceof Date,
    }));
  }
});
