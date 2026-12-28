import { MongoClient, type ClientSession } from "mongodb";
import { afterAll, afterEach, describe, expect, inject, it } from "vitest";
import { mongoTransaction } from "./index";

describe("mongoTransaction()", () => {
  const client = new MongoClient(inject("mongoUrl"));
  const orders = client
    .db("transaction_test")
    .collection<{ _id: string; total: number }>("orders");

  afterEach(async () => {
    await orders.deleteMany();
  });

  afterAll(() => client.close());

  it("commits, and returns the result", async () => {
    const result = await mongoTransaction(client).run(async (tx) => {
      await orders.insertOne(
        { _id: "ord_1", total: 40 },
        { session: tx as ClientSession },
      );
      return "placed";
    });

    expect(result).toBe("placed");
    expect(await orders.find().toArray()).toEqual([
      { _id: "ord_1", total: 40 },
    ]);
  });

  it("rolls back, and rethrows the error", async () => {
    const command = mongoTransaction(client).run(async (tx) => {
      await orders.insertOne(
        { _id: "ord_1", total: 40 },
        { session: tx as ClientSession },
      );
      throw new Error("command failed");
    });

    await expect(command).rejects.toThrow("command failed");
    expect(await orders.find().toArray()).toEqual([]);
  });

  it("runs transactions that write the same document one after another", async () => {
    const { run } = mongoTransaction(client);
    await orders.insertOne({ _id: "ord_1", total: 0 });
    const addToTotal = () =>
      run(async (tx) => {
        const session = tx as ClientSession;
        const order = await orders.findOne({ _id: "ord_1" }, { session });
        const total = (order?.total ?? 0) + 10;
        await orders.updateOne(
          { _id: "ord_1" },
          { $set: { total } },
          { session },
        );
      });

    await Promise.all([addToTotal(), addToTotal(), addToTotal()]);

    expect(await orders.findOne()).toEqual({ _id: "ord_1", total: 30 });
  });
});
