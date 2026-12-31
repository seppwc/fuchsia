import { EventEmitter } from "node:events";
import { request } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import {
  app,
  adapter,
  command,
  defineRoles,
  writePort,
  query,
  readPort,
  serve,
  t,
  type FuchsiaServer,
  type EntryPointCall,
  type AppOptions,
} from "../../index";
import { buildOpenApiDocument, type OpenApiDocument } from "../../runtime/index";
import type { OperationMethod } from "../../internal/index";

const roles = defineRoles("customer", "staff");

const OrderRepo = writePort<{
  save(order: { id: string }): Promise<void>;
}>("OrderRepo");

const StockPort = readPort<{
  available(sku: string): Promise<number>;
}>("StockPort");

function createCheckStockQuery(method?: OperationMethod) {
  return query({
    method,
    access: roles.any("customer"),
    schema: {
      input: t.object({ sku: t.string(), qty: t.int().min(1) }),
      output: t.object({ available: t.int() }),
      errors: {
        outOfStock: t.object({ sku: t.string() }),
      },
    },
    uses: { stock: StockPort },
    async run({ input, uses, ok, fail }) {
      if (input.sku === "BOOM") {
        throw new Error("unexpected failure");
      }
      const available = await uses.stock.available(input.sku);
      if (available < input.qty) {
        return fail.outOfStock({ sku: input.sku });
      }
      return ok({ available });
    },
    examples: [
      {
        name: "in stock",
        input: { sku: "SKU-1", qty: 1 },
        actor: { id: "c1", role: "customer" },
        given: { stock: { available: 5 } },
        expect: { output: { available: 5 } },
      },
    ],
  });
}

describe("serve (node:http)", () => {
  const activeServers: FuchsiaServer[] = [];

  afterEach(async () => {
    while (activeServers.length > 0) {
      const server = activeServers.pop();
      if (server) {
        await server.close();
      }
    }
  });

  async function startCheckStockServer(
    options: Pick<AppOptions, "maxBodyBytes" | "onError" | "openapi"> = {},
  ): Promise<FuchsiaServer> {
    const server = await serve(app({
      contexts: {
        operations: {
          "inventory.checkStock": createCheckStockQuery(),
          "inventory.searchStock": createCheckStockQuery("POST"),
        },
      },
      adapters: [adapter(StockPort, { available: async () => 5 })],
      authenticate: (call) => {
        const token = call.headers?.["x-actor"];
        if (token === "customer") return { id: "c1", role: "customer" };
        if (token === "staff") return { id: "s1", role: "staff" };
        return null;
      },
      maxBodyBytes: options.maxBodyBytes,
      onError: options.onError,
      openapi: options.openapi,
    }), { port: 0 });
    activeServers.push(server);
    return server;
  }

  it("fails startup when any port referenced by contexts lacks an adapter", async () => {
    const placeOrder = command({
      access: roles.any("customer"),
      schema: {
        input: t.object({ id: t.string() }),
        output: t.object({ ok: t.boolean() }),
        errors: {},
      },
      uses: { orders: OrderRepo },
      run: ({ ok }) => ok({ ok: true }),
      examples: [
        {
          name: "valid",
          input: { id: "ord_1" },
          actor: { id: "cust_1", role: "customer" },
          given: { orders: { save: undefined } },
          expect: { output: { ok: true } },
        },
      ],
    });

    await expect(
      serve(app({
        contexts: { operations: { "ordering.placeOrder": placeOrder } },
        adapters: [],
      }), { port: 0 }),
    ).rejects.toThrow(/OrderRepo/);
  });

  it.each([
    {
      name: "200 ok",
      op: "inventory.checkStock",
      search: "sku=SKU-1&qty=2",
      actor: "customer",
      expectedStatus: 200,
      expectedBody: { ok: true, data: { available: 5 } },
    },
    {
      name: "401 unauthenticated",
      op: "inventory.checkStock",
      search: "sku=SKU-1&qty=1",
      actor: undefined,
      expectedStatus: 401,
      expectedBody: { ok: false, error: "unauthenticated" },
    },
    {
      name: "403 forbidden",
      op: "inventory.checkStock",
      search: "sku=SKU-1&qty=1",
      actor: "staff",
      expectedStatus: 403,
      expectedBody: { ok: false, error: "forbidden" },
    },
    {
      name: "404 unknown operation",
      op: "inventory.missing",
      search: "",
      actor: "customer",
      expectedStatus: 404,
      expectedBody: { ok: false, error: "notFound" },
    },
    {
      name: "422 domain failure",
      op: "inventory.checkStock",
      search: "sku=SKU-1&qty=10",
      actor: "customer",
      expectedStatus: 422,
      expectedBody: { ok: false, error: "outOfStock", data: { sku: "SKU-1" } },
    },
    {
      name: "500 unexpected throw",
      op: "inventory.checkStock",
      search: "sku=BOOM&qty=1",
      actor: "customer",
      expectedStatus: 500,
      expectedBody: { ok: false, error: "internal" },
    },
  ])(
    "serves GET /rpc/<ctx>.<op> with $name",
    async ({ op, search, actor, expectedStatus, expectedBody }) => {
      const server = await startCheckStockServer();
      const res = await fetch(`${server.url}/rpc/${op}?${search}`, {
        headers: actor ? { "x-actor": actor } : {},
      });
      const json = await res.json();

      expect(res.status).toBe(expectedStatus);
      expect(json).toEqual(expectedBody);
    },
  );

  it("reads each kind of field from the query string of a GET", async () => {
    const input = t.object({
      text: t.string(),
      count: t.int(),
      open: t.boolean(),
      tags: t.array(t.string()),
      pages: t.array(t.int()),
      none: t.array(t.string()),
      note: t.optional(t.string()),
    });
    const echo = query({
      access: "public",
      schema: {
        input,
        output: t.object({ json: t.string() }),
        errors: {},
      },
      uses: {},
      run: ({ input: received, ok }) => ok({ json: JSON.stringify(received) }),
      examples: [
        {
          name: "echoes",
          input: { text: "", count: 0, open: true, tags: [], pages: [], none: [] },
          expect: {
            output: {
              json: '{"text":"","count":0,"open":true,"tags":[],"pages":[],"none":[]}',
            },
          },
        },
      ],
    });
    const server = await serve(app({
      contexts: { operations: { "demo.echo": echo } },
      adapters: [],
    }), { port: 0 });
    activeServers.push(server);

    const res = await fetch(
      `${server.url}/rpc/demo.echo?text=5&count=2&open=false&tags=a%26b&pages=1&pages=2`,
    );
    const { data } = (await res.json()) as { data: { json: string } };

    expect(JSON.parse(data.json)).toEqual({
      text: "5",
      count: 2,
      open: false,
      tags: ["a&b"],
      pages: [1, 2],
      none: [],
    });
  });

  it("does not let responses to GET be stored, because they depend on the caller", async () => {
    const server = await startCheckStockServer();

    const res = await fetch(`${server.url}/rpc/inventory.checkStock`);

    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 405 to the wrong method, and never runs a command for a GET", async () => {
    let runs = 0;
    const restock = command({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({}),
        errors: {},
      },
      uses: {},
      run({ ok }) {
        runs += 1;
        return ok({});
      },
      examples: [{ name: "restocks", input: {}, expect: { output: {} } }],
    });
    const server = await serve(app({
      contexts: {
        operations: {
          "inventory.checkStock": createCheckStockQuery(),
          "inventory.restock": restock,
        },
      },
      adapters: [adapter(StockPort, { available: async () => 5 })],
    }), { port: 0 });
    activeServers.push(server);

    const commandRes = await fetch(`${server.url}/rpc/inventory.restock`);
    const queryRes = await fetch(`${server.url}/rpc/inventory.checkStock`, { method: "POST" });

    expect([commandRes.status, commandRes.headers.get("allow")]).toEqual([405, "POST"]);
    expect([queryRes.status, queryRes.headers.get("allow")]).toEqual([405, "GET, HEAD"]);
    expect(await commandRes.json()).toEqual({ ok: false, error: "methodNotAllowed" });
    expect(runs).toBe(0);
  });

  it("returns 400 invalidInput when input fails schema validation", async () => {
    const server = await startCheckStockServer();

    const res = await fetch(`${server.url}/rpc/inventory.searchStock`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-actor": "customer" },
      body: JSON.stringify({ sku: "SKU-1", qty: 0 }),
    });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json).toMatchObject({ ok: false, error: "invalidInput" });
  });

  it("returns 400 invalidInput for malformed JSON request body", async () => {
    const server = await startCheckStockServer();

    const res = await fetch(`${server.url}/rpc/inventory.searchStock`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-actor": "customer" },
      body: "{bad-json",
    });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json).toEqual({
      ok: false,
      error: "invalidInput",
      data: { issues: [{ path: [], code: "invalid_json", message: "Invalid JSON input" }] },
    });
  });

  it("returns 404 notFound for unknown HTTP routes", async () => {
    const server = await startCheckStockServer();

    const res = await fetch(`${server.url}/unknown/route`);
    const json = await res.json();

    expect(res.status).toBe(404);
    expect(json).toEqual({ ok: false, error: "notFound" });
  });

  it("returns 413 payloadTooLarge when request body exceeds maxBodyBytes", async () => {
    const server = await startCheckStockServer({ maxBodyBytes: 16 });

    const res = await fetch(`${server.url}/rpc/inventory.searchStock`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-actor": "customer" },
      body: JSON.stringify({ sku: "SKU-LONGER-THAN-16", qty: 1 }),
    });
    const json = await res.json();

    expect(res.status).toBe(413);
    expect(json).toEqual({ ok: false, error: "payloadTooLarge" });
  });

  it("forwards unexpected HTTP-layer errors to onError and returns 500", async () => {
    const reported: Array<{ error: unknown; call: EntryPointCall }> = [];
    const server = await startCheckStockServer({
      onError: (error, call) => {
        reported.push({ error, call });
      },
    });

    const fakeReq = new EventEmitter() as unknown as import("node:http").IncomingMessage;
    Object.assign(fakeReq, {
      method: "POST",
      url: "/rpc/inventory.searchStock",
      headers: { "x-actor": "customer" },
      socket: {},
    });
    let statusCode = 0;
    let rawResponse = "";
    const fakeRes = Object.assign(new EventEmitter(), {
      headersSent: false,
      writeHead(status: number) {
        statusCode = status;
        return this;
      },
      end(chunk?: string) {
        if (chunk) rawResponse = chunk;
      },
    }) as unknown as import("node:http").ServerResponse;

    const emitPromise = new Promise<void>((resolveDone) => {
      const originalEnd = fakeRes.end.bind(fakeRes);
      fakeRes.end = ((chunk?: string) => {
        originalEnd(chunk);
        resolveDone();
      }) as typeof fakeRes.end;
    });

    server.server.emit("request", fakeReq, fakeRes);
    fakeReq.emit("error", new Error("stream reset"));
    await emitPromise;

    expect(statusCode).toBe(500);
    expect(JSON.parse(rawResponse)).toEqual({ ok: false, error: "internal" });
    expect(reported).toHaveLength(1);
    expect((reported[0]!.error as Error).message).toBe("stream reset");
    expect(reported[0]!.call.name).toBe("inventory.searchStock");
  });

  it.each([
    ["//", 404],
    ["*", 400],
    ["http://proxied.example/missing", 404],
  ])("answers the request target %s with %i, without reporting an error", async (target, status) => {
    const errors: unknown[] = [];
    const server = await startCheckStockServer({ onError: (error) => errors.push(error) });

    const receivedStatus = await requestStatus(server, target);

    expect(receivedStatus).toBe(status);
    expect(errors).toEqual([]);
  });

  it("serves the OpenAPI document at GET /openapi.json", async () => {
    const ping = query({
      access: "public",
      schema: {
        input: t.object({ echo: t.string() }),
        output: t.object({ reply: t.string() }),
        errors: {
          emptyEcho: t.object({ reason: t.string() }),
        },
      },
      uses: {},
      run: ({ input, ok }) => ok({ reply: input.echo }),
      examples: [
        {
          name: "ok",
          input: { echo: "hi" },
          actor: null,
          expect: { output: { reply: "hi" } },
        },
      ],
    });

    const server = await serve(app({
      contexts: { operations: { "system.ping": ping } },
      openapi: { access: "public", name: "Billing", version: "2.3.0" },
    }), { port: 0 });
    activeServers.push(server);

    const res = await fetch(`${server.url}/openapi.json`);
    const doc = await res.json();

    expect(res.status).toBe(200);
    expect(doc).toEqual(buildOpenApiDocument({ "system.ping": ping }, { name: "Billing", version: "2.3.0" }));
  });

  it("announces the sunset of an operation in its responses", async () => {
    const ping = query({
      access: "public",
      schema: {
        input: t.object({ id: t.string() }),
        output: t.object({}),
        errors: {},
      },
      uses: {},
      sunset: "2027-06-01",
      run: ({ ok }) => ok({}),
      examples: [{ name: "answers", input: { id: "1" }, expect: { output: {} } }],
    });
    const server = await serve(app({
      contexts: { operations: { "health.ping": ping } },
      openapi: { access: "public" },
    }), { port: 0 });

    const success = await fetch(`${server.url}/rpc/health.ping?id=1`);
    const failure = await fetch(`${server.url}/rpc/health.ping`);
    await server.close();

    expect([success.status, success.headers.get("sunset")]).toEqual([
      200,
      "Tue, 01 Jun 2027 00:00:00 GMT",
    ]);
    expect([failure.status, failure.headers.get("sunset")]).toEqual([
      400,
      "Tue, 01 Jun 2027 00:00:00 GMT",
    ]);
  });

  it("takes the name and version that are left out from the package.json", async () => {
    const server = await startCheckStockServer({ openapi: { access: "public", version: "2.3.0" } });

    const { info } = (await (await fetch(`${server.url}/openapi.json`)).json()) as OpenApiDocument;

    expect(info).toEqual({ title: "fuchsiajs", version: "2.3.0" });
  });

  it("does not serve /openapi.json unless it is turned on", async () => {
    const server = await startCheckStockServer();

    const res = await fetch(`${server.url}/openapi.json`, { headers: { "x-actor": "staff" } });

    expect(res.status).toBe(404);
  });

  it.each([
    ["nobody", 401],
    ["customer", 403],
    ["staff", 200],
  ])("serves /openapi.json to the roles in its access (%s gets %i)", async (actor, status) => {
    const server = await startCheckStockServer({ openapi: { access: roles.any("staff") } });

    const res = await fetch(`${server.url}/openapi.json`, { headers: { "x-actor": actor } });

    expect(res.status).toBe(status);
  });

  /** `fetch()` normalizes the target, so this sends it as is. */
  function requestStatus(server: FuchsiaServer, target: string): Promise<number | undefined> {
    return new Promise((resolveStatus, rejectStatus) => {
      request({ port: server.port, path: target }, (res) => {
        res.resume();
        resolveStatus(res.statusCode);
      })
        .on("error", rejectStatus)
        .end();
    });
  }
});
