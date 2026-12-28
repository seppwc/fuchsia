import { MongoMemoryReplSet } from "mongodb-memory-server";
import type {} from "vitest";
import type { GlobalSetupContext } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext {
    readonly mongoUrl: string;
  }
}

/** Starts one replica set for all test files, because MongoDB has no transactions without one. */
export default async function startReplicaSet({ provide }: GlobalSetupContext) {
  const replicaSet = await MongoMemoryReplSet.create({
    replSet: { storageEngine: "wiredTiger" },
  });
  provide("mongoUrl", replicaSet.getUri());
  return () => replicaSet.stop();
}
