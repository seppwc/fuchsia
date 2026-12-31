import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { OpenApiOptions } from "../../composition/app";
import {
  app,
  createCookieSession,
  createRequestHandler,
  defineRoles,
  type HttpResponse,
  type OpenApiUi,
} from "../../index";

const roles = defineRoles("staff");
const session = createCookieSession({ secret: "a-secret-of-at-least-32-characters" });

describe("app({ openapi: { ui } })", () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "fuchsia-openapi-ui-"));
    writeFileSync(join(directory, "ui.js"), "start();");
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it("serves the page of the UI with the name of the app", async () => {
    const response = await get("/openapi", { access: "public", name: "Billing", ui: createUi() });

    expect(response).toMatchObject({
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      body: "Billing without a session",
    });
  });

  it("gives the page the CSRF token of the visitor", async () => {
    const [cookie] = session.createSessionCookie({ id: "sam", role: "staff" }).split(";");

    const response = await get(
      "/openapi",
      { access: "public", name: "Billing", ui: createUi() },
      cookie,
    );
    const csrfToken = String(response.body).replace("Billing ", "");

    const sessionToken = session.readRawSessionToken({ cookie }) ?? undefined;

    expect(session.verifyCsrfToken(csrfToken, sessionToken)).toBe(true);
  });

  it("serves the files of the UI", async () => {
    const response = await get("/openapi/ui.js", { access: "public", ui: createUi() });

    expect(response.headers["content-type"]).toBe("application/javascript; charset=utf-8");
    expect(String(response.body)).toBe("start();");
  });

  it.each(["/openapi", "/openapi/ui.js"])("refuses %s to those without access", async (path) => {
    const response = await get(path, { access: roles.any("staff"), ui: createUi() });

    expect(response.status).toBe(401);
  });

  it("serves only the files that the UI names", async () => {
    writeFileSync(join(directory, "secret.txt"), "secret");

    const response = await get("/openapi/secret.txt", { access: "public", ui: createUi() });

    expect(response.status).toBe(404);
  });

  it("has no page without a UI", async () => {
    const response = await get("/openapi", { access: "public" });

    expect(response.status).toBe(404);
  });

  function createUi(): OpenApiUi {
    return {
      assets: { "ui.js": join(directory, "ui.js") },
      renderPage: ({ title, csrfToken }) => `${title} ${csrfToken ?? "without a session"}`,
    };
  }

  async function get(
    target: string,
    openapi: OpenApiOptions,
    cookie?: string,
  ): Promise<HttpResponse> {
    const handle = await createRequestHandler(app({ contexts: {}, session, openapi }));
    return handle({ method: "GET", target, headers: { cookie }, body: new Uint8Array() });
  }
});
