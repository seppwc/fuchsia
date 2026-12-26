import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { readFiles } from "./documented-app.js";

const EXAMPLE_DIR = fileURLToPath(new URL("../../examples/support-desk", import.meta.url));

describe("examples/support-desk", () => {
  const cleanups = [];

  afterEach(async () => {
    for (const cleanUp of cleanups.splice(0).reverse()) await cleanUp();
  });

  it("has the same code as the tutorial", () => {
    const documented = readFiles("tutorials/support-desk");

    expect(readSources()).toEqual(
      Object.fromEntries(documented.map(({ path, content }) => [path, content])),
    );
  });

  it("opens, lists, and closes a ticket, and keeps it after a restart", async () => {
    const databaseFile = join(createTempDir(), "tickets.db");
    const firstRun = await startExample(databaseFile);

    const opened = await firstRun.post("openTicket", "customer", { subject: "Cannot log in" });
    const { ticketId } = opened.body.data;
    const listed = await firstRun.get("listOpenTickets", "agent");
    const closed = await firstRun.post("closeTicket", "agent", { ticketId });
    const closedAgain = await firstRun.post("closeTicket", "agent", { ticketId });
    await firstRun.stop();
    const secondRun = await startExample(databaseFile);
    const reread = await secondRun.get(`getTicket?ticketId=${ticketId}`, "customer");

    expect(listed.body.data.tickets).toEqual([{ ticketId, subject: "Cannot log in" }]);
    expect(closed.body).toEqual({ ok: true, data: { status: "closed" } });
    expect([closedAgain.status, closedAgain.body.error]).toEqual([422, "notOpen"]);
    expect(firstRun.output()).toContain(`New ticket ${ticketId}: Cannot log in`);
    expect(reread.body.data).toEqual({ subject: "Cannot log in", status: "closed" });
  });

  it("hides a ticket from other customers, and lets only agents close it", async () => {
    const app = await startExample(join(createTempDir(), "tickets.db"));
    const opened = await app.post("openTicket", "customer", { subject: "Cannot log in" });
    const { ticketId } = opened.body.data;

    const read = await app.get(`getTicket?ticketId=${ticketId}`, "other-customer");
    const closed = await app.post("closeTicket", "customer", { ticketId });

    expect(read.status).toBe(404);
    expect(closed.status).toBe(403);
  });

  function readSources() {
    const paths = readdirSync(join(EXAMPLE_DIR, "src"), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(EXAMPLE_DIR.length + 1));
    return Object.fromEntries(
      paths.map((path) => [path, readFileSync(join(EXAMPLE_DIR, path), "utf8")]),
    );
  }

  function createTempDir() {
    const directory = mkdtempSync(join(tmpdir(), "support-desk-"));
    cleanups.push(() => rmSync(directory, { recursive: true, force: true }));
    return directory;
  }

  async function startExample(databaseFile) {
    // Node.js 22.6 needs the flag for node:sqlite. Later versions ignore it.
    const child = spawn(process.execPath, ["--experimental-sqlite", "src/app.ts"], {
      cwd: EXAMPLE_DIR,
      env: { ...process.env, PORT: "0", DATABASE_FILE: databaseFile },
    });
    const exited = once(child, "exit");
    const stop = async () => {
      child.kill();
      await exited;
    };
    cleanups.push(stop);

    let output = "";
    const url = await new Promise((resolve, reject) => {
      const collect = (chunk) => {
        output += chunk;
        const address = output.match(/Listening on (\S+)\n/);
        if (address) resolve(address[1]);
      };
      child.stdout.on("data", collect);
      child.stderr.on("data", collect);
      child.on("error", reject);
      child.on("exit", () => reject(new Error(`The example stopped:\n${output}`)));
    });

    const call = async (operation, actor, init) => {
      const response = await fetch(`${url}/rpc/tickets.${operation}`, {
        ...init,
        headers: { authorization: `Bearer ${actor}`, "content-type": "application/json" },
      });
      return { status: response.status, body: await response.json() };
    };
    return {
      get: (operation, actor) => call(operation, actor),
      post: (operation, actor, input) =>
        call(operation, actor, { method: "POST", body: JSON.stringify(input) }),
      output: () => output,
      stop,
    };
  }
});
