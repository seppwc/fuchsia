import { describe, expect, it } from "vitest";
import { app, createRequestHandler, type AppOptions, type HttpResponse } from "../../index";

const DEFAULT_POLICY =
  "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; object-src 'none'";

describe("security headers", () => {
  it("adds them to every response", async () => {
    const { status, headers } = await respond();

    expect(status).toBe(404);
    expect(headers).toMatchObject({
      "content-security-policy": DEFAULT_POLICY,
      "x-content-type-options": "nosniff",
      "content-type": "application/json; charset=utf-8",
    });
  });

  it("replaces, adds, and leaves out headers", async () => {
    const { headers } = await respond({
      "Content-Security-Policy": "default-src 'none'",
      "strict-transport-security": "max-age=31536000",
      "x-content-type-options": null,
    });

    expect(headers).toMatchObject({
      "content-security-policy": "default-src 'none'",
      "strict-transport-security": "max-age=31536000",
    });
    expect(headers).not.toHaveProperty("x-content-type-options");
  });

  it("does not replace the headers of the response itself", async () => {
    const { headers } = await respond({ "content-type": "text/plain" });

    expect(headers["content-type"]).toBe("application/json; charset=utf-8");
  });

  it.each([
    ["not a name", "x", /valid HTTP token/],
    ["x-note", "two\nlines", /Invalid character/],
  ])("rejects the header %j: %j at startup", (name, value, message) => {
    expect(() => app({ contexts: {}, securityHeaders: { [name]: value } })).toThrow(message);
  });

  async function respond(
    securityHeaders?: AppOptions["securityHeaders"],
  ): Promise<HttpResponse> {
    const handle = await createRequestHandler(app({ contexts: {}, securityHeaders }));
    return handle({ method: "GET", target: "/nowhere", headers: {}, body: Buffer.alloc(0) });
  }
});
