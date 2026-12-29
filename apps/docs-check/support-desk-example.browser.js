import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabaseFile, startApp } from "./running-app.js";

const EXAMPLE_DIR = fileURLToPath(new URL("../../examples/support-desk", import.meta.url));
const { CHROME_PATH } = process.env;

describe("examples/support-desk in a browser", () => {
  const database = createDatabaseFile();
  let app;
  let browser;
  const blockedByPolicy = [];

  beforeAll(async () => {
    app = await startApp(EXAMPLE_DIR, database.path);
    browser = await chromium.launch(
      CHROME_PATH ? { executablePath: CHROME_PATH } : { channel: "chrome" },
    );
  });

  afterAll(async () => {
    await browser?.close();
    await app?.stop();
    database.remove();
  });

  it("takes a ticket from a question to an answer, and closes it", async () => {
    const customer = await signIn("Ada");
    const staff = await signIn("Sam");

    await customer.getByLabel("Subject").fill("Dark <mode>?");
    await customer.getByLabel("What happened?").fill("My eyes hurt.");
    await customer.getByRole("button", { name: "Open ticket" }).click();
    await staff.reload();
    await staff.getByRole("link", { name: "Dark <mode>?" }).click();
    await staff.getByLabel("Reply").fill("Coming next week.");
    await staff.getByRole("button", { name: "Send reply" }).click();
    await customer.reload();
    await customer.getByRole("link", { name: "Dark <mode>? Answered" }).click();
    const messages = await customer.locator(".messages .body").allTextContents();
    await staff.getByRole("button", { name: "Close ticket" }).click();
    await customer.getByLabel("Reply").fill("Thanks!");
    await customer.getByRole("button", { name: "Send reply" }).click();

    expect(messages).toEqual(["My eyes hurt.", "Coming next week."]);
    expect(new URL(staff.url()).pathname).toBe("/tickets/queue");
    expect(await customer.getByRole("alert").textContent()).toContain("closed in the meantime");
    expect(app.output()).toContain("[to cus_ada] New answer: Dark <mode>?");
  });

  it("returns to the form with a message when the subject is blank", async () => {
    const customer = await signIn("Ada");

    await customer.getByLabel("Subject").fill(" ");
    await customer.getByLabel("What happened?").fill("Help!");
    await customer.getByRole("button", { name: "Open ticket" }).click();

    expect(await customer.getByRole("alert").textContent()).toContain("Write a subject");
  });

  it.each([
    ["Ada", "/tickets/conversation?ticketId=tkt_sample_export", 404, "There is nothing here"],
    ["Ada", "/tickets/queue", 403, "This page is not for your account"],
    ["Sam", "/tickets/mine", 403, "This page is not for your account"],
  ])("does not show %s %s", async (name, path, status, heading) => {
    const page = await signIn(name);

    const response = await page.goto(app.url + path);

    expect(response.status()).toBe(status);
    expect(await page.getByRole("heading").textContent()).toBe(heading);
  });

  it("asks for a new sign-in after signing out", async () => {
    const page = await signIn("Ben");

    await page.getByRole("button", { name: "Sign out" }).click();
    const response = await page.goto(`${app.url}/tickets/mine`);

    expect(response.status()).toBe(401);
    expect(await page.getByRole("link", { name: "Go to sign in" }).isVisible()).toBe(true);
  });

  it("needs nothing that the content security policy blocks", async () => {
    const page = await signIn("Ada");

    await page.goto(`${app.url}/`);
    await page.goto(`${app.url}/tickets/mine`);

    expect(blockedByPolicy).toEqual([]);
  });

  /** Each person gets their own cookies. */
  async function signIn(name) {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on("console", (message) => {
      if (message.text().includes("Content Security Policy")) blockedByPolicy.push(message.text());
    });
    await page.goto(`${app.url}/accounts/sign-in`);
    await page.getByRole("button", { name }).click();
    return page;
  }
});
