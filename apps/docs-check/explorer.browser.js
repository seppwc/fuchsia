import { explorer } from "@fuchsiajs/explorer";
import { app, command, createCookieSession, defineRoles, query, serve, t } from "fuchsiajs";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { CHROME_PATH } = process.env;
const STAFF = { id: "sam", role: "staff" };

const roles = defineRoles("staff");
const session = createCookieSession({ secret: "a-secret-of-at-least-32-characters" });

const issueInvoice = command({
  access: roles.any("staff"),
  schema: {
    input: t.object({ customerId: t.string().min(1) }),
    output: t.object({ invoiceId: t.string() }),
    errors: { customerBlocked: t.void() },
  },
  uses: {},
  run: ({ input, ok }) => ok({ invoiceId: `inv_${input.customerId}` }),
  examples: [
    {
      name: "issues",
      input: { customerId: "ada" },
      actor: STAFF,
      expect: { output: { invoiceId: "inv_ada" } },
    },
  ],
});

const findInvoices = query({
  access: roles.any("staff"),
  schema: {
    input: t.object({ ids: t.array(t.string()) }),
    output: t.object({ found: t.array(t.string()) }),
    errors: {},
  },
  uses: {},
  run: ({ input, ok }) => ok({ found: input.ids }),
  examples: [
    { name: "finds", input: { ids: ["1"] }, actor: STAFF, expect: { output: { found: ["1"] } } },
  ],
});

describe("@fuchsiajs/explorer in a browser", () => {
  const operations = {
    "billing.issueInvoice": issueInvoice,
    "reports.findInvoices": findInvoices,
  };
  const servers = [];
  let browser;

  beforeAll(async () => {
    browser = await chromium.launch(
      CHROME_PATH ? { executablePath: CHROME_PATH } : { channel: "chrome" },
    );
  });

  afterAll(async () => {
    await browser?.close();
    await Promise.all(servers.map((server) => server.close()));
  });

  it("calls a command as the user who is signed in", async () => {
    const { url } = await start({
      session,
      openapi: { access: roles.any("staff"), ui: explorer() },
    });
    const [cookie] = session.createSessionCookie(STAFF).split(";");
    const { page } = await open(`${url}/openapi`, { cookie });

    await page.getByText("billing.issueInvoice").click();
    await page.getByLabel("Input as JSON").fill('{ "customerId": "ada" }');
    await page.getByRole("button", { name: "Run command" }).click();

    await page.getByRole("status").getByText('"invoiceId": "inv_ada"').waitFor();
    expect(await page.getByRole("status").textContent()).toMatch(/^200 in \d+ ms/);
  });

  it("calls a linked query with the token that the visitor enters", async () => {
    const { url } = await start({
      authenticate: ({ headers }) => (headers.authorization === "Bearer secret" ? STAFF : null),
      openapi: { access: "public", ui: explorer() },
    });
    const { page } = await open(`${url}/openapi#reports.findInvoices`);
    const run = page.getByRole("button", { name: "Run query" });

    await page.getByLabel("Input as JSON").fill('{ "ids": ["1", "2"] }');
    await run.click();
    await page.getByRole("status").getByText('"unauthenticated"').waitFor();
    await page.getByLabel("Bearer token").fill("secret");
    await run.click();

    await page.getByRole("status").getByText('"found"').waitFor();
    expect(await page.getByRole("status").textContent()).toMatch(/"1",\s+"2"/);
  });

  it("shows the operations of one context at a time", async () => {
    const { url } = await start({ openapi: { access: "public", ui: explorer() } });
    const { page } = await open(`${url}/openapi`);
    const visibleOperations = page.locator("summary:visible code");

    const before = await visibleOperations.allTextContents();
    await page.getByRole("tab", { name: "billing" }).press("ArrowRight");
    const after = await visibleOperations.allTextContents();
    await page.reload();
    await page.getByRole("tab", { name: "reports", selected: true }).waitFor();

    expect(before).toEqual(["billing.issueInvoice"]);
    expect(after).toEqual(["reports.findInvoices"]);
  });

  it("finds operations of every context by name", async () => {
    const { url } = await start({ openapi: { access: "public", ui: explorer() } });
    const { page } = await open(`${url}/openapi`);

    await page.getByLabel("Find an operation").fill("INVOICE");

    expect(await page.locator("summary:visible code").allTextContents()).toEqual([
      "billing.issueInvoice",
      "reports.findInvoices",
    ]);
    expect(await page.locator("h2:visible").allTextContents()).toEqual(["billing", "reports"]);
  });

  it("says what is wrong with the input instead of sending it", async () => {
    const { url } = await start({ openapi: { access: "public", ui: explorer() } });
    const { page } = await open(`${url}/openapi#billing.issueInvoice`);

    await page.getByLabel("Input as JSON").fill("{ customerId");
    await page.getByRole("button", { name: "Run command" }).click();

    await page.getByRole("status").getByText("The input is not valid JSON.").waitFor();
  });

  it("loads nothing from elsewhere, and nothing that the security headers block", async () => {
    const { url } = await start({ openapi: { access: "public", name: "Billing", ui: explorer() } });
    const { page, problems, origins } = await open(`${url}/openapi#billing.issueInvoice`);

    await page.getByText("customerBlocked").waitFor();

    expect(await page.title()).toBe("Billing");
    expect([...origins]).toEqual([url]);
    expect(problems).toEqual([]);
  });

  async function start(options) {
    const server = await serve(app({ contexts: { operations }, ...options }), { port: 0 });
    servers.push(server);
    return server;
  }

  async function open(url, headers = {}) {
    const page = await browser.newPage({ extraHTTPHeaders: headers });
    const problems = [];
    const origins = new Set();
    page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("request", (request) => origins.add(new URL(request.url()).origin));
    await page.goto(url);
    return { page, problems, origins };
  }
});
