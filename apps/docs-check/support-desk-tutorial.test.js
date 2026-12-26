import { afterEach, describe, expect, it } from "vitest";
import { createDocumentedApp } from "./documented-app.js";
import { createDatabaseFile, startApp } from "./running-app.js";

describe("the Build a Support Desk tutorial", () => {
  const cleanups = [];

  afterEach(async () => {
    for (const cleanUp of cleanups.splice(0).reverse()) await cleanUp();
  });

  it("opens, lists, and closes a ticket, and keeps it after a restart", async () => {
    const appDir = createDocumentedApp("support-desk-run", ["tutorials/support-desk"]);
    const databaseFile = createDatabase();
    const firstRun = await startTutorial(appDir, databaseFile);

    const opened = await firstRun.post("openTicket", "customer", { subject: "Cannot log in" });
    const { ticketId } = opened.body.data;
    const listed = await firstRun.get("listOpenTickets", "agent");
    const closed = await firstRun.post("closeTicket", "agent", { ticketId });
    const closedAgain = await firstRun.post("closeTicket", "agent", { ticketId });
    await firstRun.stop();
    const secondRun = await startTutorial(appDir, databaseFile);
    const reread = await secondRun.get(`getTicket?ticketId=${ticketId}`, "customer");

    expect(listed.body.data.tickets).toEqual([{ ticketId, subject: "Cannot log in" }]);
    expect(closed.body).toEqual({ ok: true, data: { status: "closed" } });
    expect([closedAgain.status, closedAgain.body.error]).toEqual([422, "notOpen"]);
    expect(firstRun.output()).toContain(`New ticket ${ticketId}: Cannot log in`);
    expect(reread.body.data).toEqual({ subject: "Cannot log in", status: "closed" });
  });

  it("hides a ticket from other customers, and lets only agents close it", async () => {
    const appDir = createDocumentedApp("support-desk-access", ["tutorials/support-desk"]);
    const app = await startTutorial(appDir, createDatabase());
    const opened = await app.post("openTicket", "customer", { subject: "Cannot log in" });
    const { ticketId } = opened.body.data;

    const read = await app.get(`getTicket?ticketId=${ticketId}`, "other-customer");
    const closed = await app.post("closeTicket", "customer", { ticketId });

    expect(read.status).toBe(404);
    expect(closed.status).toBe(403);
  });

  function createDatabase() {
    const { path, remove } = createDatabaseFile();
    cleanups.push(remove);
    return path;
  }

  async function startTutorial(appDir, databaseFile) {
    const app = await startApp(appDir, databaseFile);
    cleanups.push(app.stop);

    const call = async (operation, actor, init) => {
      const response = await fetch(`${app.url}/rpc/tickets.${operation}`, {
        ...init,
        headers: { authorization: `Bearer ${actor}`, "content-type": "application/json" },
      });
      return { status: response.status, body: await response.json() };
    };
    return {
      ...app,
      get: (operation, actor) => call(operation, actor),
      post: (operation, actor, input) =>
        call(operation, actor, { method: "POST", body: JSON.stringify(input) }),
    };
  }
});
