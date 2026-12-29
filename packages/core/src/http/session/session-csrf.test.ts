import { afterEach, describe, expect, it } from "vitest";
import { command } from "../../application/operations/operation";
import { defineRoles } from "../../application/access/roles";
import { t } from "../../schema/t";
import { app } from "../../composition/app";
import { serve, type FuchsiaServer } from "../server/node-server";
import { createCookieSession } from "./cookie-session";
import { hmacSign } from "./signature";

const roles = defineRoles("customer");

describe("createCookieSession", () => {
  it("creates a cookie for HTTPS that ends after a day, and reads the verified payload", () => {
    const session = createCookieSession<{ id: string; role: string }>({
      secret: "test-signing-secret",
      cookieName: "sid",
    });

    const cookieHeader = session.createSessionCookie({ id: "u1", role: "customer" });
    const rawToken = cookieHeader.split(";")[0]!.slice("sid=".length);
    const verified = session.readSession({ cookie: `sid=${rawToken}` });

    expect(cookieHeader).toBe(
      `sid=${rawToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400; Secure`,
    );
    expect(verified).toEqual({ id: "u1", role: "customer" });
  });

  it("rejects tampered session cookies", () => {
    const session = createCookieSession<{ id: string; role: string }>({
      secret: "test-signing-secret",
      cookieName: "sid",
    });
    const rawToken = session.sign({ id: "u1", role: "customer" });
    const tamperedToken = `${rawToken.slice(0, -1)}${rawToken.endsWith("a") ? "b" : "a"}`;

    const verified = session.readSession({ cookie: `sid=${tamperedToken}` });

    expect(verified).toBeNull();
  });

  it("clears the session cookie with Max-Age=0", () => {
    const session = createCookieSession<{ id: string }>({
      secret: "test-signing-secret",
      cookieName: "sid",
      path: "/app",
      sameSite: "Strict",
      secure: true,
    });

    const cleared = session.clearSessionCookie();

    expect(cleared).toBe("sid=; Path=/app; HttpOnly; SameSite=Strict; Max-Age=0; Secure");
  });

  it("accepts sessions and CSRF tokens of an earlier secret, and signs with the first", () => {
    const old = createCookieSession<{ id: string }>({ secret: "old" });
    const rotated = createCookieSession<{ id: string }>({ secret: ["new", "old"] });
    const oldToken = old.sign({ id: "u1" });
    const newToken = rotated.sign({ id: "u2" });

    expect(rotated.verify(oldToken)).toEqual({ id: "u1" });
    expect(rotated.verifyCsrfToken(old.generateCsrfToken(oldToken), oldToken)).toBe(true);
    expect(old.verify(newToken)).toBeNull();
    expect(createCookieSession({ secret: "new" }).verify(newToken)).toEqual({ id: "u2" });
  });

  it.each([[""], [[]], [["new", ""]], [undefined]])("rejects the secret %j", (secret) => {
    expect(() => createCookieSession({ secret: secret as never })).toThrow(/non-empty string/);
  });

  it("leaves out Secure for development without HTTPS", () => {
    const session = createCookieSession({ secret: "test-signing-secret", secure: false });

    expect(session.createSessionCookie({ id: "u1" })).not.toContain("Secure");
  });

  it("rejects a signed token without an expiry", () => {
    const session = createCookieSession({ secret: "test-signing-secret" });
    const encoded = Buffer.from(JSON.stringify({ data: { id: "u1" } })).toString("base64url");

    const verified = session.verify(`${encoded}.${hmacSign("test-signing-secret", encoded)}`);

    expect(verified).toBeNull();
  });

  it.each([0, -1, 1.5, Infinity])("rejects a maxAgeSeconds of %d", (maxAgeSeconds) => {
    expect(() => createCookieSession({ secret: "test-signing-secret", maxAgeSeconds })).toThrow(
      /maxAgeSeconds must be a positive integer/,
    );
  });

  it("expires signed session tokens after maxAgeSeconds using injected now clock", () => {
    let currentTimeMs = 1_700_000_000_000;
    const session = createCookieSession<{ id: string }>({
      secret: "test-signing-secret",
      maxAgeSeconds: 60,
      now: () => currentTimeMs,
    });

    const token = session.sign({ id: "u1" });
    currentTimeMs += 60_000;
    const validAtBoundary = session.verify(token);
    currentTimeMs += 1;
    const expiredAfterBoundary = session.verify(token);

    expect(validAtBoundary).toEqual({ id: "u1" });
    expect(expiredAfterBoundary).toBeNull();
  });
});

describe("serve form-urlencoded POST, cookie sessions, and CSRF", () => {
  const activeServers: FuchsiaServer[] = [];

  afterEach(async () => {
    while (activeServers.length > 0) {
      const server = activeServers.pop();
      if (server) {
        await server.close();
      }
    }
  });

  it("redirects with 303 on cookie-authenticated form-urlencoded POST /rpc/<op> with valid CSRF token", async () => {
    const session = createCookieSession<{ id: string; role: string }>({
      secret: "form-secret",
    });
    const receivedInputs: Array<{ item: string; quantity: number; actorId: string }> = [];
    const placeOrder = createPlaceOrderCommand((entry) => receivedInputs.push(entry));

    const server = await serve(app({
      contexts: { operations: { "orders.place": placeOrder } },
      session,
    }), { port: 0 });
    activeServers.push(server);

    const rawSessionToken = session.sign({ id: "cust-1", role: "customer" });
    const csrfToken = session.generateCsrfToken(rawSessionToken);

    const successRes = await fetch(`${server.url}/rpc/orders.place?redirect=/orders`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: `${session.cookieName}=${rawSessionToken}`,
      },
      body: new URLSearchParams({
        item: "widget",
        quantity: "3",
        _csrf: csrfToken,
      }).toString(),
      redirect: "manual",
    });

    expect(successRes.status).toBe(303);
    expect(successRes.headers.get("location")).toBe("/orders");
    expect(receivedInputs).toEqual([{ item: "widget", quantity: 3, actorId: "cust-1" }]);
  });

  it("redirects with 303 and error query parameter when form-urlencoded POST /rpc/<op> returns a 422 error", async () => {
    const session = createCookieSession<{ id: string; role: string }>({
      secret: "form-secret",
    });
    const placeOrder = createPlaceOrderCommand();

    const server = await serve(app({
      contexts: { operations: { "orders.place": placeOrder } },
      session,
    }), { port: 0 });
    activeServers.push(server);

    const rawSessionToken = session.sign({ id: "cust-1", role: "customer" });
    const csrfToken = session.generateCsrfToken(rawSessionToken);

    const errorRes = await fetch(`${server.url}/rpc/orders.place?redirect=/orders`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: `${session.cookieName}=${rawSessionToken}`,
      },
      body: new URLSearchParams({
        item: "empty",
        quantity: "1",
        _csrf: csrfToken,
      }).toString(),
      redirect: "manual",
    });

    expect(errorRes.status).toBe(303);
    expect(errorRes.headers.get("location")).toBe("/orders?error=outOfStock");
  });

  it.each([
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/.//evil.example",
    "https://evil.example",
  ])("does not redirect a form post to another site through %j", async (redirect) => {
    const server = await serve(app({
      contexts: { operations: { "orders.place": createPlaceOrderCommand() } },
      authenticate: () => ({ id: "cust-1", role: "customer" }),
    }), { port: 0 });
    activeServers.push(server);

    const responses = await Promise.all(
      ["widget", "empty"].map((item) =>
        fetch(`${server.url}/rpc/orders.place?${new URLSearchParams({ redirect, errorRedirect: redirect })}`, {
          method: "POST",
          body: new URLSearchParams({ item, quantity: "1" }),
          headers: { referer: "https://shop.example//evil.example" },
          redirect: "manual",
        }),
      ),
    );

    expect(responses.map(({ status }) => status)).toEqual([200, 422]);
  });

  it.each([
    {
      name: "form-urlencoded POST missing _csrf",
      contentType: "application/x-www-form-urlencoded",
      headers: {} as Record<string, string>,
      body: new URLSearchParams({ item: "widget", quantity: "1" }).toString(),
    },
    {
      name: "form-urlencoded POST with invalid _csrf",
      contentType: "application/x-www-form-urlencoded",
      headers: {} as Record<string, string>,
      body: new URLSearchParams({
        item: "widget",
        quantity: "1",
        _csrf: "invalid.token",
      }).toString(),
    },
    {
      name: "JSON POST missing x-csrf-token",
      contentType: "application/json",
      headers: {} as Record<string, string>,
      body: JSON.stringify({ item: "widget", quantity: 1 }),
    },
  ])(
    "rejects cookie-authenticated mutations missing valid CSRF token ($name)",
    async ({ contentType, headers, body }) => {
      const session = createCookieSession<{ id: string; role: string }>({
        secret: "csrf-secret",
      });
      let executed = false;
      const placeOrder = createPlaceOrderCommand(() => {
        executed = true;
      });

      const server = await serve(app({
        contexts: { operations: { "orders.place": placeOrder } },
        session,
      }), { port: 0 });
      activeServers.push(server);

      const rawSessionToken = session.sign({ id: "cust-1", role: "customer" });

      const res = await fetch(`${server.url}/rpc/orders.place?redirect=/orders`, {
        method: "POST",
        headers: {
          "content-type": contentType,
          cookie: `${session.cookieName}=${rawSessionToken}`,
          ...headers,
        },
        body,
        redirect: "manual",
      });
      const json = await res.json();

      expect(res.status).toBe(403);
      expect(json).toEqual({ ok: false, error: "forbidden" });
      expect(executed).toBe(false);
    },
  );

  function createPlaceOrderCommand(
    onSuccess?: (entry: { item: string; quantity: number; actorId: string }) => void,
  ) {
    return command({
      access: roles.any("customer"),
      schema: {
        input: t.object({ item: t.string(), quantity: t.int().min(1) }),
        output: t.object({ orderId: t.string() }),
        errors: {
          outOfStock: t.object({ item: t.string() }),
        },
      },
      uses: {},
      run({ input, actor, ok, fail }) {
        if (input.item === "empty") {
          return fail.outOfStock({ item: input.item });
        }
        onSuccess?.({ item: input.item, quantity: input.quantity, actorId: actor.id });
        return ok({ orderId: "ord-1" });
      },
      examples: [
        {
          name: "places order",
          input: { item: "book", quantity: 1 },
          actor: { id: "c1", role: "customer" },
          expect: { output: { orderId: "ord-1" } },
        },
      ],
    });
  }
});
