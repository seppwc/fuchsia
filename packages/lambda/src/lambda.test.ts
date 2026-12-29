import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  app,
  command,
  createCookieSession,
  defineRoles,
  page,
  query,
  t,
} from "fuchsiajs";
import { describe, expect, it } from "vitest";
import { lambda, type LambdaHttpEvent } from "./index";

const roles = defineRoles("member");

const findOrders = query({
  access: "public",
  schema: {
    input: t.object({ limit: t.int(), tag: t.array(t.string()) }),
    output: t.object({ limit: t.int(), tags: t.array(t.string()) }),
    errors: {},
  },
  uses: {},
  run: ({ input, ok }) => ok({ limit: input.limit, tags: input.tag }),
  examples: [{ name: "rejects", input: {} as never, expect: { error: "invalidInput" } }],
});

const signIn = command({
  access: "public",
  schema: {
    input: t.object({ id: t.string() }),
    output: t.object({ id: t.string(), role: t.string() }),
    errors: {},
  },
  uses: {},
  run: ({ input, ok }) => ok({ id: input.id, role: "member" }),
  examples: [{ name: "rejects", input: {} as never, expect: { error: "invalidInput" } }],
});

const account = page({
  access: roles.any("member"),
  input: t.object({}),
  data: t.object({ id: t.string() }),
  errors: {},
  uses: {},
  load: ({ actor, ok }) => ok({ id: actor.id }),
  view: ({ id }) => `<h1>${id}</h1>`,
  examples: [{ name: "denies", input: {}, expect: { error: "unauthenticated" } }],
});

describe("lambda", () => {
  it("converts the query string of a query", async () => {
    const shop = app({ contexts: { operations: { "orders.findOrders": findOrders } } });

    const result = await lambda(shop)(
      httpEvent("GET", "/rpc/orders.findOrders", { rawQueryString: "limit=2&tag=a&tag=b%20c" }),
    );

    expect(result.statusCode).toBe(200);
    expect(JSON.parse(result.body)).toEqual({ ok: true, data: { limit: 2, tags: ["a", "b c"] } });
  });

  it.each([
    { encoding: "plain", body: '{"id":"Zoë"}', isBase64Encoded: false },
    {
      encoding: "base64",
      body: Buffer.from('{"id":"Zoë"}').toString("base64"),
      isBase64Encoded: true,
    },
  ])("reads a $encoding body", async ({ body, isBase64Encoded }) => {
    const shop = app({ contexts: { operations: { "accounts.signIn": signIn } } });

    const result = await lambda(shop)(
      httpEvent("POST", "/rpc/accounts.signIn", { body, isBase64Encoded }),
    );

    expect(JSON.parse(result.body)).toEqual({ ok: true, data: { id: "Zoë", role: "member" } });
  });

  it("does not serve operations that were left out", async () => {
    const shop = app({
      contexts: { operations: { "accounts.signIn": signIn, "orders.findOrders": findOrders } },
    });
    const handler = lambda(shop, { contexts: ["orders"] });

    const result = await handler(httpEvent("POST", "/rpc/accounts.signIn", { body: "{}" }));

    expect(result.statusCode).toBe(404);
  });

  it("signs in with cookies, across functions of one app", async () => {
    const shop = app({
      contexts: {
        operations: { "accounts.signIn": signIn },
        pages: { "site.account": account },
      },
      session: createCookieSession({ secret: "secret" }),
      sessionCommands: { signIn: "accounts.signIn" },
      renderer: { render: (html: string) => html },
    });
    const accounts = lambda(shop, { contexts: ["accounts"] });
    const web = lambda(shop, { contexts: ["site"] });

    const signedIn = await accounts(
      httpEvent("POST", "/rpc/accounts.signIn", { body: '{"id":"usr_1"}' }),
    );
    const cookie = signedIn.cookies[0]!.split(";")[0]!;
    const shown = await web(httpEvent("GET", "/site/account", { cookies: ["theme=dark", cookie] }));

    expect(signedIn.headers).not.toHaveProperty("set-cookie");
    expect(shown.body).toBe("<h1>usr_1</h1>");
  });

  it("encodes public files as base64, and leaves the body out for HEAD", async () => {
    const publicDir = mkdtempSync(join(tmpdir(), "fuchsia-lambda-"));
    writeFileSync(join(publicDir, "logo.png"), Buffer.from([0x89, 0x50, 0xff]));
    const handler = lambda(app({ contexts: {}, publicDir }));

    const file = await handler(httpEvent("GET", "/public/logo.png"));
    const head = await handler(httpEvent("HEAD", "/public/logo.png"));

    expect(file).toMatchObject({ isBase64Encoded: true, body: "iVD/" });
    expect(head).toMatchObject({ statusCode: 200, body: "" });
    rmSync(publicDir, { recursive: true });
  });

  it("tells a rate limit the address of the client", async () => {
    const event = httpEvent("GET", "/public/logo.png", {
      requestContext: { http: { method: "GET", sourceIp: "203.0.113.7" } },
    });
    const isBlocked = (address?: string) => address === "203.0.113.7";
    const handler = lambda(
      app({
        contexts: {},
        rateLimit: ({ clientAddress }) =>
          isBlocked(clientAddress) ? { retryAfterSeconds: 60 } : null,
      }),
    );

    const result = await handler(event);

    expect(result).toMatchObject({ statusCode: 429, headers: { "retry-after": "60" } });
  });

  it("rejects events in another payload format", async () => {
    const handler = lambda(app({ contexts: {} }));

    const result = handler({ ...httpEvent("GET", "/"), version: "1.0" });

    await expect(result).rejects.toThrow("only accepts payload format 2.0");
  });

  function httpEvent(
    method: string,
    rawPath: string,
    overrides: Partial<LambdaHttpEvent> = {},
  ): LambdaHttpEvent {
    return {
      version: "2.0",
      rawPath,
      rawQueryString: "",
      headers: { "content-type": "application/json" },
      isBase64Encoded: false,
      requestContext: { http: { method } },
      ...overrides,
    };
  }
});
