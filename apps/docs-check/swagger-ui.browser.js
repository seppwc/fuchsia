import { swaggerUi } from "@fuchsiajs/swagger";
import { app, command, createCookieSession, defineRoles, serve, t } from "fuchsiajs";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const { CHROME_PATH } = process.env;

const roles = defineRoles("staff");
const session = createCookieSession({ secret: "a-secret-of-at-least-32-characters" });

const issueInvoice = command({
  access: roles.any("staff"),
  schema: {
    input: t.object({ customerId: t.string() }),
    output: t.object({ invoiceId: t.string() }),
    errors: {},
  },
  uses: {},
  run: ({ input, ok }) => ok({ invoiceId: `inv_${input.customerId}` }),
  examples: [
    {
      name: "issues",
      input: { customerId: "ada" },
      actor: { id: "sam", role: "staff" },
      expect: { output: { invoiceId: "inv_ada" } },
    },
  ],
});

describe("@fuchsiajs/swagger in a browser", () => {
  let server;
  let browser;

  beforeAll(async () => {
    const billing = app({
      contexts: { operations: { "billing.issueInvoice": issueInvoice } },
      session,
      openapi: { access: roles.any("staff"), name: "Billing", ui: swaggerUi() },
    });
    server = await serve(billing, { port: 0 });
    browser = await chromium.launch(
      CHROME_PATH ? { executablePath: CHROME_PATH } : { channel: "chrome" },
    );
  });

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  it("calls a command as the user who is signed in", async () => {
    const { page } = await openAsStaff();

    await page.getByText("/rpc/billing.issueInvoice").click();
    await page.getByRole("button", { name: "Try it out" }).click();
    await page.locator("textarea").fill('{ "customerId": "ada" }');
    await page.getByRole("button", { name: "Execute" }).click();
    const response = page.locator(".live-responses-table .response");

    await response.getByText("inv_ada").first().waitFor();
    expect(await response.locator(".response-col_status").textContent()).toContain("200");
  });

  it("loads nothing from elsewhere, and nothing that the security headers block", async () => {
    const { page, problems, origins } = await openAsStaff();

    await page.getByText("/rpc/billing.issueInvoice").click();
    await page.getByRole("button", { name: "Try it out" }).waitFor();

    expect(await page.title()).toBe("Billing");
    expect([...origins]).toEqual([server.url]);
    expect(problems).toEqual([]);
  });

  async function openAsStaff() {
    const context = await browser.newContext();
    const [name, value] = session
      .createSessionCookie({ id: "sam", role: "staff" })
      .split(";")[0]
      .split(/=(.*)/);
    await context.setExtraHTTPHeaders({ cookie: `${name}=${value}` });
    const page = await context.newPage();
    const problems = [];
    const origins = new Set();
    page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
    page.on("pageerror", (error) => problems.push(error.message));
    page.on("request", (request) => {
      if (!request.url().startsWith("data:")) origins.add(new URL(request.url()).origin);
    });
    await page.goto(`${server.url}/openapi`);
    return { page, problems, origins };
  }
});
