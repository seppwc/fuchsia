import { Agent, get } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import {
  adapter,
  app,
  query,
  readPort,
  serve,
  t,
  type AppOptions,
  type FuchsiaServer,
  event,
  subscriber,
} from "../../index";
import type { ClaimedDelivery, OutboxStore } from "../../runtime/index";

const Work = readPort<{ finish(): Promise<void> }>("Work");
const OrderPlaced = event("OrderPlaced", t.object({}));

describe("close()", () => {
  let server: FuchsiaServer | undefined;

  afterEach(() => server?.close());

  it("lets an open request finish", async () => {
    const work = createWork();
    server = await startServer(work.finish);
    const response = fetch(`${server.url}/rpc/jobs.run`);
    await work.started;

    const closed = server.close();
    work.complete();
    await closed;

    expect((await response).status).toBe(200);
  });

  it("cuts off requests that take longer than timeoutMs, and reports it", async () => {
    const work = createWork();
    const reported: unknown[] = [];
    server = await startServer(work.finish, {
      onError: (error, { name }) => reported.push([name, String(error)]),
    });
    const response = fetch(`${server.url}/rpc/jobs.run`).catch(() => "cut off");
    await work.started;

    await server.close({ timeoutMs: 20 });

    expect(await response).toBe("cut off");
    expect(reported).toEqual([
      ["shutdown", "Error: Requests were cut off, because they took longer than 20 ms to finish."],
    ]);
  });

  it("does not let a client hold it up by using its connection again", async () => {
    const work = createWork();
    server = await startServer(work.finish);
    const agent = new Agent({ keepAlive: true, maxSockets: 1 });
    const url = `${server.url}/rpc/jobs.run`;
    const connection = new Promise((resolve) =>
      get(url, { agent }, (response) => {
        response.resume();
        resolve(response.headers.connection);
      }),
    );
    await work.started;

    const closed = server.close();
    work.complete();

    expect(await connection).toBe("close");
    await closed;
    agent.destroy();
  });

  it("is not ready but still answers requests during drainMs", async () => {
    server = await startServer(async () => undefined, { health: {} });

    const closed = server.close({ drainMs: 200 });
    const statuses = await Promise.all(
      ["/health/ready", "/health/live", "/rpc/jobs.run"].map(
        async (path) => (await fetch(server!.url + path)).status,
      ),
    );
    await closed;

    expect(statuses).toEqual([503, 200, 200]);
    await expect(fetch(`${server.url}/health/live`)).rejects.toThrow();
  });

  it("does not wait longer than timeoutMs for a subscriber", async () => {
    const reported: unknown[] = [];
    let startSubscriber = () => undefined as void;
    const subscriberStarted = new Promise<void>((resolve) => (startSubscriber = resolve));
    const stuck = subscriber({
      on: OrderPlaced,
      uses: {},
      run() {
        startSubscriber();
        return new Promise<void>(() => undefined);
      },
    });
    server = await serve(
      app({
        contexts: { subscribers: { "mail.stuck": stuck } },
        transaction: { run: (fn) => fn(undefined) },
        outbox: { store: outboxWith("mail.stuck") },
        onError: (error) => reported.push(String(error)),
      }),
      { port: 0 },
    );
    await subscriberStarted;

    await server.close({ timeoutMs: 20 });

    expect(reported).toEqual([
      "Error: A subscriber was still running at the end of the shutdown.",
    ]);
  });

  it("can be called twice", async () => {
    server = await startServer(async () => undefined);

    await Promise.all([server.close(), server.close()]);
  });

  it.each([{ timeoutMs: -1 }, { drainMs: 1.5 }])("rejects %j", async (options) => {
    const started = await startServer(async () => undefined);

    await expect(started.close(options)).rejects.toThrow(/whole number of milliseconds/);
    started.server.close();
  });

  function createWork() {
    let start = () => undefined as void;
    let complete = () => undefined as void;
    const started = new Promise<void>((resolve) => (start = resolve));
    const completed = new Promise<void>((resolve) => (complete = resolve));
    const finish = () => {
      start();
      return completed;
    };
    return { started, finish, complete: () => complete() };
  }

  function startServer(finish: () => Promise<void>, options: Partial<AppOptions> = {}) {
    const run = query({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({}),
        errors: {},
      },
      uses: { work: Work },
      async run({ uses, ok }) {
        await uses.work.finish();
        return ok({});
      },
      examples: [{ name: "runs", input: {}, expect: { output: {} } }],
    });
    return serve(
      app({
        contexts: { operations: { "jobs.run": run } },
        adapters: [adapter(Work, { finish })],
        ...options,
      }),
      { port: 0 },
    );
  }

  function outboxWith(subscriberName: string): OutboxStore {
    const delivery: ClaimedDelivery = {
      id: "evt_1",
      subscriber: subscriberName,
      event: OrderPlaced.create({}),
      requestId: "req_1",
      attempt: 1,
    };
    const due = [delivery];
    return {
      add: async () => undefined,
      claim: async () => due.shift() ?? null,
      complete: async () => true,
      retry: async () => undefined,
      abandon: async () => undefined,
    };
  }
});
