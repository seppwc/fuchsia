import { setTimeout as wait } from "node:timers/promises";
import { MongoClient } from "mongodb";
import { afterAll, afterEach, describe, expect, inject, it } from "vitest";
import { mongoIdempotency, mongoTransaction } from "./index";

const RECEIPT = {
  inputHash: "abc",
  output: { orderId: "ord_1", $set: { "a.b": null } },
};

describe("mongoIdempotency()", () => {
  const client = new MongoClient(inject("mongoUrl"));
  const database = client.db("idempotency_test");
  const idempotency = mongoIdempotency(database);
  const { run } = mongoTransaction(client);

  afterEach(async () => {
    await database.collection("fuchsia_idempotency").deleteMany();
  });

  afterAll(() => client.close());

  it("returns the receipt of a key after its transaction committed", async () => {
    const first = await run(async (tx) => {
      const reserved = await idempotency.reserve("key_1", tx);
      await idempotency.save("key_1", RECEIPT, tx);
      return reserved;
    });
    const second = await run((tx) => idempotency.reserve("key_1", tx));

    expect(first).toBeNull();
    expect(second).toEqual(RECEIPT);
  });

  it("frees a key when its transaction rolls back", async () => {
    const failed = run(async (tx) => {
      await idempotency.reserve("key_1", tx);
      throw new Error("command failed");
    });
    await expect(failed).rejects.toThrow("command failed");

    const reserved = await run((tx) => idempotency.reserve("key_1", tx));

    expect(reserved).toBeNull();
  });

  it("waits for a transaction that holds the same key", async () => {
    let second: Promise<unknown> | undefined;

    await run(async (tx) => {
      await idempotency.reserve("key_1", tx);
      second = run((otherTx) => idempotency.reserve("key_1", otherTx));
      await wait(100);
      await idempotency.save("key_1", RECEIPT, tx);
    });

    expect(await second).toEqual(RECEIPT);
  });
});
