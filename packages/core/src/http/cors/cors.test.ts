import { describe, expect, it } from "vitest";
import {
  app,
  createRequestHandler,
  page,
  query,
  t,
  type HttpRequest,
  type RequestHandler,
} from "../../index";

const ping = query({
  access: "public",
  input: t.object({}),
  output: t.object({ pong: t.boolean() }),
  errors: {},
  uses: {},
  run: ({ ok }) => ok({ pong: true }),
  examples: [{ name: "answers", input: {}, expect: { output: { pong: true } } }],
});

const home = page({
  access: "public",
  input: t.object({}),
  data: t.object({}),
  errors: {},
  uses: {},
  load: ({ ok }) => ok({}),
  view: () => "",
  examples: [{ name: "loads", input: {}, expect: { data: {} } }],
});

describe("app({ cors })", () => {
  it("lets an allowed site read the response of an operation", async () => {
    const handle = await createHandler(["https://app.example.com"]);

    const response = await handle(get("/rpc/health.ping", "https://app.example.com"));

    expect(response.status).toBe(200);
    expect(response.headers).toMatchObject({
      "access-control-allow-origin": "https://app.example.com",
      vary: "origin",
    });
  });

  it("lets an allowed site read a failure too", async () => {
    const handle = await createHandler(["https://app.example.com"]);

    const response = await handle(get("/rpc/health.unknown", "https://app.example.com"));

    expect(response.status).toBe(404);
    expect(response.headers).toMatchObject({
      "access-control-allow-origin": "https://app.example.com",
    });
  });

  it("answers a preflight with the headers that the site wants to send", async () => {
    const handle = await createHandler(["https://app.example.com"]);

    const response = await handle(preflight("https://app.example.com"));

    expect(response.status).toBe(204);
    expect(response.headers).toMatchObject({
      "access-control-allow-origin": "https://app.example.com",
      "access-control-allow-methods": "GET, POST",
      "access-control-allow-headers": "authorization,content-type",
    });
  });

  it.each(["https://evil.example", "http://app.example.com", "https://app.example.com.evil.example"])(
    "does not allow %s",
    async (origin) => {
      const handle = await createHandler(["https://app.example.com"]);

      const responses = [
        await handle(get("/rpc/health.ping", origin)),
        await handle(preflight(origin)),
      ];

      expect(responses.map(({ headers }) => headers["access-control-allow-origin"])).toEqual([
        undefined,
        undefined,
      ]);
      expect(responses.map(({ headers }) => headers.vary)).toEqual(["origin", "origin"]);
    },
  );

  it("does not open up pages, which contain CSRF tokens", async () => {
    const handle = await createHandler(["https://app.example.com"]);

    const response = await handle(get("/", "https://app.example.com"));

    expect(response.status).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("never allows cookies", async () => {
    const handle = await createHandler(["https://app.example.com"]);

    const response = await handle(preflight("https://app.example.com"));

    expect(response.headers["access-control-allow-credentials"]).toBeUndefined();
  });

  it.each(["*", "app.example.com", "https://app.example.com/", "https://app.example.com/home"])(
    "rejects %s, which is not an origin",
    (origin) => {
      expect(() => app({ contexts: {}, cors: { origins: [origin] } })).toThrow(
        `invalid origin "${origin}"`,
      );
    },
  );

  function createHandler(origins: readonly string[]): Promise<RequestHandler> {
    return createRequestHandler(
      app({
        contexts: { operations: { "health.ping": ping } },
        pages: { index: home },
        renderer: { render: () => "<h1>Home</h1>" },
        cors: { origins },
      }),
    );
  }

  function get(target: string, origin: string): HttpRequest {
    return { method: "GET", target, headers: { origin }, body: Buffer.alloc(0) };
  }

  function preflight(origin: string): HttpRequest {
    return {
      method: "OPTIONS",
      target: "/rpc/health.ping",
      headers: {
        origin,
        "access-control-request-method": "GET",
        "access-control-request-headers": "authorization,content-type",
      },
      body: Buffer.alloc(0),
    };
  }
});
