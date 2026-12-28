import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDocumentedApp } from "./documented-app.js";
import { createDatabaseFile, startApp } from "./running-app.js";

const PAGES = ["tutorials/support-desk", "tutorials/custom-outbox"];
const NOTIFIER = "src/contexts/notifications/adapters/console-staff-notifier.ts";
const DELIVERY = { timeout: 10_000 };

describe("the Write Your Own Outbox tutorial", () => {
  const cleanups = [];

  afterEach(async () => {
    for (const cleanUp of cleanups.splice(0).reverse()) await cleanUp();
  });

  it("delivers an alert after a restart when the first attempt failed", async () => {
    const appDir = createDocumentedApp("custom-outbox-restart", PAGES);
    const databaseFile = createDatabase();
    const notifierFile = join(appDir, NOTIFIER);
    const workingNotifier = readFileSync(notifierFile, "utf8");
    writeFileSync(notifierFile, workingNotifier.replace("console.log(", "throw new Error("));
    const firstRun = await start(appDir, databaseFile);

    const opened = await openTicket(firstRun, "Cannot log in");
    await vi.waitFor(() => expect(firstRun.output()).toContain("Error: New ticket"), DELIVERY);
    await firstRun.stop();
    writeFileSync(notifierFile, workingNotifier);
    const secondRun = await start(appDir, databaseFile);

    expect(opened.ok).toBe(true);
    await vi.waitFor(
      () => expect(secondRun.output()).toContain(`New ticket ${opened.data.ticketId}`),
      DELIVERY,
    );
  });

  it("opens tickets, and alerts once for each, while a slow subscriber runs", async () => {
    const appDir = createDocumentedApp("custom-outbox-slow", PAGES);
    const notifierFile = join(appDir, NOTIFIER);
    const slowNotifier = readFileSync(notifierFile, "utf8").replace(
      "console.log(",
      "await new Promise((resolve) => setTimeout(resolve, 100));\n    console.log(",
    );
    writeFileSync(notifierFile, slowNotifier);
    const app = await start(appDir, createDatabase());

    const first = await openTicket(app, "First");
    const others = await Promise.all([openTicket(app, "Second"), openTicket(app, "Third")]);

    const ticketIds = [first, ...others].map(({ data }) => data?.ticketId);
    await vi.waitFor(() => expect(alertedTicketIds(app)).toEqual(ticketIds.sort()), DELIVERY);
  });

  function alertedTicketIds(app) {
    return [...app.output().matchAll(/New ticket (\S+):/g)].map(([, ticketId]) => ticketId).sort();
  }

  function createDatabase() {
    const { path, remove } = createDatabaseFile();
    cleanups.push(remove);
    return path;
  }

  async function start(appDir, databaseFile) {
    const app = await startApp(appDir, databaseFile);
    cleanups.push(app.stop);
    return app;
  }

  async function openTicket(app, subject) {
    const response = await fetch(`${app.url}/rpc/tickets.openTicket`, {
      method: "POST",
      headers: { authorization: "Bearer customer", "content-type": "application/json" },
      body: JSON.stringify({ subject }),
    });
    return response.json();
  }
});
