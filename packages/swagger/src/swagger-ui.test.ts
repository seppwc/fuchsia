import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { swaggerUi } from "./swagger-ui";

describe("swaggerUi", () => {
  it("has every file that its page loads", () => {
    const { renderPage, assets } = swaggerUi();

    const html = renderPage({ title: "Billing", csrfToken: null });
    const files = [...html.matchAll(/(?:src|href)="openapi\/([^"]+)"/g)].map(([, file]) => file);

    expect(files).toEqual(Object.keys(assets));
    expect(Object.values(assets).filter((path) => !existsSync(path))).toEqual([]);
  });

  it("escapes the name of the app", () => {
    const html = swaggerUi().renderPage({ title: "<b>&", csrfToken: null });

    expect(html).toContain("<title>&lt;b&gt;&amp;</title>");
  });

  it.each([
    ["token", true],
    [null, false],
  ])("has a CSRF token only for a visitor with a session (%s)", (csrfToken, isPresent) => {
    const html = swaggerUi().renderPage({ title: "Billing", csrfToken });

    expect(html.includes('<meta name="csrf-token" content="token">')).toBe(isPresent);
  });
});
