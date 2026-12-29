import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { createDatabaseFile, startApp } from "./running-app.js";

const EXAMPLE_DIR = fileURLToPath(new URL("../../examples/support-desk", import.meta.url));

describe("the build of examples/support-desk", () => {
  const cleanups = [];

  afterEach(async () => {
    for (const cleanUp of cleanups.splice(0).reverse()) await cleanUp();
  });

  it("shows names that one context gets from another, which browsers cannot ask for", async () => {
    const url = await startBuild();
    const signedIn = await fetch(`${url}/rpc/accounts.signIn`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: url },
      body: JSON.stringify({ accountId: "stf_sam" }),
    });
    const cookie = signedIn.headers.get("set-cookie").split(";")[0];

    const queue = await fetch(`${url}/tickets/queue`, { headers: { cookie } });
    const internal = await fetch(`${url}/rpc/accounts.findAccount?accountId=cus_ada`);

    expect(await queue.text()).toContain("Sam");
    expect(internal.status).toBe(404);
  });

  async function startBuild() {
    execFileSync("pnpm", ["build"], { cwd: EXAMPLE_DIR });
    const { path, remove } = createDatabaseFile();
    cleanups.push(remove);
    const app = await startApp(EXAMPLE_DIR, path, "dist/server.js");
    cleanups.push(app.stop);
    return app.url;
  }
});
