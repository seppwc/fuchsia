import type { AddressInfo } from "node:net";
import { http } from "@google-cloud/functions-framework";
import { getTestServer } from "@google-cloud/functions-framework/testing";
import { app, command, createCookieSession, query, t } from "fuchsiajs";
import { afterEach, describe, expect, it } from "vitest";
import { cloudFunction, type CloudFunctionHandler } from "./index";

const signIn = command({
  access: "public",
  input: t.object({ id: t.optional(t.string()) }),
  output: t.object({ id: t.string(), role: t.string() }),
  errors: {},
  uses: {},
  run: ({ input, ok }) => ok({ id: input.id ?? "guest", role: "member" }),
  examples: [{ name: "rejects", input: { id: 1 } as never, expect: { error: "invalidInput" } }],
});

const findOrders = query({
  access: "public",
  input: t.object({ limit: t.int() }),
  output: t.object({ limit: t.int() }),
  errors: {},
  uses: {},
  run: ({ input, ok }) => ok({ limit: input.limit }),
  examples: [{ name: "rejects", input: {} as never, expect: { error: "invalidInput" } }],
});

const shop = app({
  contexts: { operations: { "accounts.signIn": signIn, "orders.findOrders": findOrders } },
  session: createCookieSession({ secret: "secret" }),
  sessionCommands: { signIn: "accounts.signIn" },
});

describe("cloudFunction in Google's functions framework", () => {
  let closeServer = () => {};

  afterEach(() => closeServer());

  it.each([
    { type: "application/json", body: '{"id":"Zoë"}', id: "Zoë" },
    { type: "application/json", body: undefined, id: "guest" },
    { type: "text/plain", body: '{"id":"usr_1"}', id: "usr_1" },
  ])("reads a $type body: $body", async ({ type, body, id }) => {
    const url = await startFunction(cloudFunction(shop));

    const response = await fetch(`${url}/rpc/accounts.signIn`, {
      method: "POST",
      headers: { "content-type": type },
      body,
    });

    expect(await response.json()).toEqual({ ok: true, data: { id, role: "member" } });
  });

  it("answers a form with a redirect and a session cookie", async () => {
    const url = await startFunction(cloudFunction(shop));

    const response = await fetch(`${url}/rpc/accounts.signIn?redirect=/site/home`, {
      method: "POST",
      body: new URLSearchParams({ id: "usr_1" }),
      redirect: "manual",
    });

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/site/home");
    expect(response.headers.get("set-cookie")).toContain("fuchsia_session=");
  });

  it("converts the query string of a query", async () => {
    const url = await startFunction(cloudFunction(shop));

    const response = await fetch(`${url}/rpc/orders.findOrders?limit=2`);

    expect(await response.json()).toEqual({ ok: true, data: { limit: 2 } });
  });

  it("does not serve operations that were left out", async () => {
    const orders = cloudFunction(shop, {
      operations: { "orders.findOrders": findOrders },
      policies: {},
    });
    const url = await startFunction(orders);

    const response = await fetch(`${url}/rpc/accounts.signIn`, { method: "POST" });

    expect(response.status).toBe(404);
  });

  async function startFunction(handler: CloudFunctionHandler): Promise<string> {
    http("shop", handler);
    const server = getTestServer("shop");
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    closeServer = () => server.close();
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }
});
