import { describe, expect, expectTypeOf, it } from "vitest";
import { createRpcClient, RpcResponseError } from "./index";

type Api = {
  billing: {
    issueInvoice: {
      input: { invoiceId: string };
      output: { status: string };
      errors: { alreadyIssued: { invoiceId: string } };
    };
  };
};

describe("createRpcClient", () => {
  it("posts the input to the operation and returns its outcome", async () => {
    const requests: Request[] = [];
    const client = createRpcClient<Api>({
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

  it("returns a declared error with its typed payload", async () => {
    const client = createRpcClient<Api>({
      baseUrl: "https://api.example",
      fetch: respondWith({ ok: false, error: "alreadyIssued", data: { invoiceId: "inv_1" } }),
    });

    const outcome = await client.billing.issueInvoice({ invoiceId: "inv_1" });

    if (outcome.ok || outcome.error !== "alreadyIssued") throw new Error("Expected alreadyIssued");
    expectTypeOf(outcome.data).toEqualTypeOf<{ invoiceId: string }>();
    expect(outcome.data).toEqual({ invoiceId: "inv_1" });
  });

  it("rejects when the response is not an outcome", async () => {
    const client = createRpcClient<Api>({
      baseUrl: "https://api.example",
      fetch: async () => new Response("<h1>Bad gateway</h1>", { status: 502 }),
    });

    await expect(client.billing.issueInvoice({ invoiceId: "inv_1" })).rejects.toThrow(
      new RpcResponseError("billing.issueInvoice", 502),
    );
  });

  it("can be returned from an async function", async () => {
    const client = createRpcClient<Api>({ baseUrl: "https://api.example" });

    await expect(Promise.resolve(client)).resolves.toBe(client);
  });

  function respondWith(body: unknown, requests: Request[] = []): typeof fetch {
    return async (input, init) => {
      requests.push(new Request(input, init));
      return Response.json(body);
    };
  }
});
