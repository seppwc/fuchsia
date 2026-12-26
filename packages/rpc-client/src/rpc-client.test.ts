import { describe, expect, expectTypeOf, it } from "vitest";
import { createRpcClient, RpcResponseError, type RpcApiDescription } from "./index";

type Api = {
  billing: {
    issueInvoice: {
      input: { invoiceId: string; lines?: number[]; note?: string };
      output: { status: string };
      errors: { alreadyIssued: { invoiceId: string } };
    };
    getInvoice: {
      input: { invoiceId: string; lines?: number[]; note?: string };
      output: { status: string };
      errors: {};
    };
  };
};

const api: RpcApiDescription<Api> = { getOperations: ["billing.getInvoice"] };

describe("createRpcClient", () => {
  it("posts the input to the operation and returns its outcome", async () => {
    const requests: Request[] = [];
    const client = createRpcClient({
      api,
      baseUrl: "https://api.example/v1/",
      headers: async () => ({ authorization: "Bearer demo" }),
      fetch: respondWith({ ok: true, data: { status: "issued" } }, requests),
    });

    const outcome = await client.billing.issueInvoice({ invoiceId: "inv_1" });

    expect(outcome).toEqual({ ok: true, data: { status: "issued" } });
    expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
      "POST https://api.example/v1/rpc/billing.issueInvoice",
    ]);
    expect(requests[0]!.headers.get("authorization")).toBe("Bearer demo");
    expect(await requests[0]!.json()).toEqual({ invoiceId: "inv_1" });
  });

  it("calls the operations in getOperations with GET, and the input in the query string", async () => {
    const requests: Request[] = [];
    const client = createRpcClient({
      api,
      baseUrl: "https://api.example",
      headers: { authorization: "Bearer demo" },
      fetch: respondWith({ ok: true, data: { status: "issued" } }, requests),
    });

    await client.billing.getInvoice({ invoiceId: "a&b=ü", lines: [1, 2], note: undefined });

    const [request] = requests;
    const url = new URL(request!.url);
    expect([request!.method, url.pathname]).toEqual(["GET", "/rpc/billing.getInvoice"]);
    expect([...url.searchParams]).toEqual([
      ["invoiceId", "a&b=ü"],
      ["lines", "1"],
      ["lines", "2"],
    ]);
    expect(request!.headers.get("authorization")).toBe("Bearer demo");
  });

  it("sends the idempotency key of a call as a header, next to the other headers", async () => {
    const requests: Request[] = [];
    const client = createRpcClient({
      api,
      baseUrl: "https://api.example",
      headers: { authorization: "Bearer demo" },
      fetch: respondWith({ ok: true, data: { status: "issued" } }, requests),
    });

    await client.billing.issueInvoice({ invoiceId: "inv_1" }, { idempotencyKey: "key_1" });

    expect(requests[0]!.headers.get("idempotency-key")).toBe("key_1");
    expect(requests[0]!.headers.get("authorization")).toBe("Bearer demo");
  });

  it("returns a declared error with its typed payload", async () => {
    const client = createRpcClient({
      api,
      baseUrl: "https://api.example",
      fetch: respondWith({ ok: false, error: "alreadyIssued", data: { invoiceId: "inv_1" } }),
    });

    const outcome = await client.billing.issueInvoice({ invoiceId: "inv_1" });

    if (outcome.ok || outcome.error !== "alreadyIssued") throw new Error("Expected alreadyIssued");
    expectTypeOf(outcome.data).toEqualTypeOf<{ invoiceId: string }>();
    expect(outcome.data).toEqual({ invoiceId: "inv_1" });
  });

  it("rejects when the response is not an outcome", async () => {
    const client = createRpcClient({
      api,
      baseUrl: "https://api.example",
      fetch: async () => new Response("<h1>Bad gateway</h1>", { status: 502 }),
    });

    await expect(client.billing.issueInvoice({ invoiceId: "inv_1" })).rejects.toThrow(
      new RpcResponseError("billing.issueInvoice", 502),
    );
  });

  it("can be returned from an async function", async () => {
    const client = createRpcClient({ api, baseUrl: "https://api.example" });

    await expect(Promise.resolve(client)).resolves.toBe(client);
  });

  function respondWith(body: unknown, requests: Request[] = []): typeof fetch {
    return async (input, init) => {
      requests.push(new Request(input, init));
      return Response.json(body);
    };
  }
});
