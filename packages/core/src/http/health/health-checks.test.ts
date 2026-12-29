import { afterEach, describe, expect, it, vi } from "vitest";
import { app, createRequestHandler, type AppOptions } from "../../index";

describe("health", () => {
  afterEach(() => void vi.useRealTimers());

  it.each(["/health/live", "/health/ready"])("answers %s without checks", async (target) => {
    const response = await request(target, { health: {} });

    expect(response).toMatchObject({
      status: 200,
      headers: { "cache-control": "no-store" },
      body: '{"ok":true}',
    });
  });

  it.each([
    { target: "/health/ready", status: 503, body: '{"ok":false,"error":"unavailable"}' },
    { target: "/health/live", status: 200, body: '{"ok":true}' },
  ])("answers $target with $status while a check fails", async ({ target, status, body }) => {
    const checks = {
      cache: () => undefined,
      database: () => Promise.reject(new Error("connection refused")),
    };

    const response = await request(target, { health: { checks }, onError: () => undefined });

    expect(response).toMatchObject({ status, body });
  });

  it("reports why a check failed to onError, and not to the client", async () => {
    const reported: unknown[] = [];
    const database = () => {
      throw new Error("connection refused");
    };

    await request("/health/ready", {
      health: { checks: { database } },
      onError: (error, { name }) => reported.push([name, String(error)]),
    });

    expect(reported).toEqual([["health:database", "Error: connection refused"]]);
  });

  it("fails when a check does not finish", async () => {
    vi.useFakeTimers();
    const stuck = () => new Promise(() => undefined);

    const response = request("/health/ready", {
      health: { checks: { stuck } },
      onError: () => undefined,
    });
    await vi.advanceTimersByTimeAsync(5_000);

    expect((await response).status).toBe(503);
  });

  it("runs the checks once for requests at the same time, and again later", async () => {
    let runs = 0;
    const database = async () => void (runs += 1);
    const handle = await createRequestHandler(app({ contexts: {}, health: { checks: { database } } }));
    const ready = { method: "GET", target: "/health/ready", headers: {}, body: Buffer.alloc(0) };

    await Promise.all([handle(ready), handle(ready), handle(ready)]);
    await handle(ready);

    expect(runs).toBe(2);
  });

  it("is not subject to rateLimit", async () => {
    const rateLimit = () => ({ retryAfterSeconds: 60 });

    const response = await request("/health/ready", { health: {}, rateLimit });

    expect(response.status).toBe(200);
  });

  it("is off by default", async () => {
    const response = await request("/health/live", {});

    expect(response.status).toBe(404);
  });

  async function request(target: string, options: Partial<AppOptions>) {
    const handle = await createRequestHandler(app({ contexts: {}, ...options }));
    return handle({ method: "GET", target, headers: {}, body: Buffer.alloc(0) });
  }
});
