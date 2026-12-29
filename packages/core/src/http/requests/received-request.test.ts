import { request as sendRequest } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  adapter,
  app,
  query,
  readPort,
  serve,
  t,
  type AdapterContext,
  type AppOptions,
  type FuchsiaServer,
} from "../../index";

const Reports = readPort<{ load(): Promise<string> }>("Reports");

const showReport = query({
  access: "public",
  schema: {
    input: t.object({}),
    output: t.string(),
    errors: {},
  },
  uses: { reports: Reports },
  run: async ({ uses, ok }) => ok(await uses.reports.load()),
  examples: [{ name: "shows", input: {}, given: { reports: { load: "" } }, expect: { output: "" } }],
});

describe("request context", () => {
  let server: FuchsiaServer | undefined;

  afterEach(async () => {
    await server?.close();
  });

  it("uses the request ID of a proxy, and returns it", async () => {
    const url = await start(async ({ requestId }) => requestId);

    const response = await fetch(url, { headers: { "x-request-id": "req_1" } });

    expect(await response.json()).toEqual({ ok: true, data: "req_1" });
    expect(response.headers.get("x-request-id")).toBe("req_1");
  });

  it.each(["two words", "a".repeat(129)])("replaces the unsafe request ID %j", async (requestId) => {
    const url = await start(async (context) => context.requestId);

    const response = await fetch(url, { headers: { "x-request-id": requestId } });

    expect(response.headers.get("x-request-id")).toMatch(/^[\w-]{36}$/);
  });

  it("aborts the signal of adapters after requestTimeoutMs", async () => {
    const reported: unknown[] = [];
    const url = await start(untilAborted, {
      requestTimeoutMs: 20,
      onError: (error) => reported.push(error),
    });

    const response = await fetch(url);

    expect(response.status).toBe(500);
    expect(String(reported[0])).toMatch(/TimeoutError/);
  });

  it("tells adapters the deadline", async () => {
    const url = await start(async ({ deadline }) => String(deadline?.getTime()), {
      requestTimeoutMs: 60_000,
    });
    const sentAt = Date.now();

    const { data } = (await (await fetch(url)).json()) as { data: string };

    expect(Number(data) - sentAt).toBeGreaterThanOrEqual(60_000);
    expect(Number(data) - Date.now()).toBeLessThanOrEqual(60_000);
  });

  it("aborts the signal of adapters when the client disconnects", async () => {
    let signal: AbortSignal | undefined;
    const url = await start((context) => {
      signal = context.signal;
      return untilAborted(context);
    });
    const client = sendRequest(url).on("error", () => undefined);
    client.end();
    await vi.waitFor(() => expect(signal?.aborted).toBe(false));

    client.destroy();

    await vi.waitFor(() => expect(signal?.aborted).toBe(true));
  });

  it("does not abort the signal after it has responded", async () => {
    let signal: AbortSignal | undefined;
    const url = await start(async (context) => {
      signal = context.signal;
      return "done";
    });

    await (await fetch(url, { headers: { connection: "close" } })).text();
    await server?.close();
    server = undefined;

    expect(signal?.aborted).toBe(false);
  });

  it.each([0, 1.5])("rejects a requestTimeoutMs of %d", (requestTimeoutMs) => {
    expect(() => app({ contexts: {}, requestTimeoutMs })).toThrow(/positive integer/);
  });

  function untilAborted({ signal }: AdapterContext): Promise<string> {
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    });
  }

  async function start(
    load: (context: AdapterContext) => Promise<string>,
    options: Partial<AppOptions> = {},
  ): Promise<string> {
    server = await serve(
      app({
        contexts: { operations: { "reports.show": showReport } },
        adapters: [adapter(Reports, (context) => ({ load: () => load(context) }))],
        ...options,
      }),
      { port: 0 },
    );
    return `${server.url}/rpc/reports.show`;
  }
});
