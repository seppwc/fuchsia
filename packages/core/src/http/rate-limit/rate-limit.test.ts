import { afterEach, describe, expect, it } from "vitest";
import {
  app,
  command,
  createRequestHandler,
  page,
  serve,
  t,
  type AppOptions,
  type FuchsiaServer,
} from "../../index";
import type { RateLimitedRequest } from "./rate-limit";

describe("rateLimit", () => {
  let server: FuchsiaServer | undefined;

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it("answers 429 without running the operation", async () => {
    const signedInIds: string[] = [];
    const response = await signIn(
      { rateLimit: () => ({ retryAfterSeconds: 1.2 }) },
      (id) => signedInIds.push(id),
    );

    expect(response).toMatchObject({
      status: 429,
      headers: { "retry-after": "2", "x-content-type-options": "nosniff" },
      body: '{"ok":false,"error":"rateLimited"}',
    });
    expect(signedInIds).toEqual([]);
  });

  it("lets a request through for null, also later", async () => {
    const response = await signIn({ rateLimit: async () => null });

    expect(response.status).toBe(200);
    expect(response.headers).not.toHaveProperty("retry-after");
  });

  it("receives the operation, headers, and address of the client", async () => {
    const received: RateLimitedRequest[] = [];
    server = await serve(
      createApp({
        rateLimit: (request) => {
          received.push(request);
          return null;
        },
      }),
      { port: 0 },
    );

    await fetch(`${server.url}/rpc/accounts.signIn`, {
      method: "POST",
      headers: { "x-request-id": "req_1" },
      body: '{"id":"usr_1"}',
    });

    expect(received).toMatchObject([
      {
        name: "accounts.signIn",
        clientAddress: "127.0.0.1",
        requestId: "req_1",
        headers: { "x-request-id": "req_1" },
      },
    ]);
  });

  it("shows browsers the error page", async () => {
    const response = await signIn(
      { rateLimit: () => ({ retryAfterSeconds: 60 }), errorPage: "error" },
      undefined,
      { accept: "text/html" },
    );

    expect(response).toMatchObject({
      status: 429,
      headers: { "retry-after": "60" },
      body: "429 rateLimited",
    });
  });

  it("fails the request and reports the error when it throws", async () => {
    const reported: unknown[] = [];
    const response = await signIn({
      rateLimit: () => Promise.reject(new Error("Redis is down")),
      onError: (error, { name }) => reported.push([name, String(error)]),
    });

    expect(response.status).toBe(500);
    expect(reported).toEqual([["accounts.signIn", "Error: Redis is down"]]);
  });

  async function signIn(
    options: Partial<AppOptions<string>>,
    onSignIn?: (id: string) => void,
    headers = {},
  ) {
    const handle = await createRequestHandler(createApp(options, onSignIn));
    return handle({
      method: "POST",
      target: "/rpc/accounts.signIn",
      headers,
      body: Buffer.from('{"id":"usr_1"}'),
    });
  }

  function createApp(options: Partial<AppOptions<string>>, onSignIn?: (id: string) => void) {
    const signInCommand = command({
      access: "public",
      schema: {
        input: t.object({ id: t.string() }),
        output: t.object({ id: t.string() }),
        errors: {},
      },
      uses: {},
      run({ input, ok }) {
        onSignIn?.(input.id);
        return ok(input);
      },
      examples: [{ name: "signs in", input: { id: "a" }, expect: { output: { id: "a" } } }],
    });
    const failure = t.object({ status: t.int(), error: t.string() });
    const errorPage = page({
      access: "public",
      input: failure,
      data: failure,
      errors: {},
      uses: {},
      load: ({ input, ok }) => ok(input),
      view: ({ status, error }) => `${status} ${error}`,
      examples: [
        {
          name: "shows the status",
          input: { status: 404, error: "notFound" },
          expect: { data: { status: 404, error: "notFound" } },
        },
      ],
    });
    return app({
      contexts: { operations: { "accounts.signIn": signInCommand } },
      pages: { error: errorPage },
      renderer: { render: (html) => html },
      ...options,
    });
  }
});
