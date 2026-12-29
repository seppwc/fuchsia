import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  app,
  command,
  createCookieSession,
  defineRoles,
  page,
  serve,
  t,
  type FuchsiaServer,
  type AppOptions,
} from "../../index";

const roles = defineRoles("member");
const FORM = "application/x-www-form-urlencoded";

describe("serve sign-in, page forms, and error pages", () => {
  const activeServers: FuchsiaServer[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    await Promise.all(activeServers.splice(0).map((server) => server.close()));
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("signs in through a form, posts a page's form with its token, and signs out", async () => {
    const { url } = await startServer();

    const signedIn = await postForm(`${url}/rpc/accounts.signIn?redirect=/accounts/home`, {
      password: "correct",
    });
    const cookie = readCookie(signedIn);
    const home = await fetch(`${url}/accounts/home`, { headers: { cookie } });
    const csrfToken = /name="_csrf" value="([^"]+)"/.exec(await home.text())?.[1] ?? "";
    const signedOut = await postForm(
      `${url}/rpc/accounts.signOut?redirect=/`,
      { _csrf: csrfToken },
      { cookie },
    );

    expect([signedIn.status, signedIn.headers.get("location")]).toEqual([303, "/accounts/home"]);
    expect([home.status, home.headers.get("cache-control")]).toEqual([200, "no-store"]);
    expect([signedOut.status, signedOut.headers.get("location")]).toEqual([303, "/"]);
    expect(signedOut.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("does not start a session when the command fails", async () => {
    const { url } = await startServer();

    const res = await postForm(`${url}/rpc/accounts.signIn?redirect=/sign-in`, {
      password: "wrong",
    });

    expect(res.headers.get("location")).toBe("/sign-in?error=wrongPassword");
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("sends failures to errorRedirect, and successes to redirect", async () => {
    const { url } = await startServer();
    const action = `${url}/rpc/accounts.signIn?redirect=/accounts/home&errorRedirect=/sign-in`;

    const failed = await postForm(action, { password: "wrong" });
    const succeeded = await postForm(action, { password: "correct" });

    expect(failed.headers.get("location")).toBe("/sign-in?error=wrongPassword");
    expect(succeeded.headers.get("location")).toBe("/accounts/home");
  });

  it("does not let another site sign a visitor in", async () => {
    const { url } = await startServer();

    const res = await postForm(
      `${url}/rpc/accounts.signIn`,
      { password: "correct" },
      { "sec-fetch-site": "cross-site" },
    );

    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("does not sign out without the CSRF token", async () => {
    const { url } = await startServer();
    const cookie = readCookie(await postForm(`${url}/rpc/accounts.signIn`, { password: "correct" }));

    const res = await postForm(`${url}/rpc/accounts.signOut`, {}, { cookie });

    expect(res.status).toBe(403);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("returns to the form when its input is invalid", async () => {
    const { url } = await startServer();

    const res = await postForm(`${url}/rpc/accounts.signIn?redirect=/sign-in`, {});

    expect([res.status, res.headers.get("location")]).toEqual([
      303,
      "/sign-in?error=invalidInput",
    ]);
  });

  it("drops the error of an earlier attempt when it returns to the referring page", async () => {
    const { url } = await startServer();

    const res = await postForm(
      `${url}/rpc/accounts.signIn`,
      { password: "correct" },
      { referer: `${url}/sign-in?next=1&error=wrongPassword` },
    );

    expect(res.headers.get("location")).toBe("/sign-in?next=1");
  });

  it.each([
    ["a missing page", "/nope", 404, "<h1>404 notFound</h1>"],
    ["a page that needs a session", "/accounts/home", 401, "<h1>401 unauthenticated</h1>"],
  ])("shows browsers the error page for %s", async (_case, path, status, html) => {
    const { url } = await startServer({ errorPage: "site.error" });

    const res = await fetch(`${url}${path}`, { headers: { accept: "text/html,*/*;q=0.8" } });

    expect(res.status).toBe(status);
    expect(await res.text()).toBe(html);
  });

  it("keeps JSON failures for clients that do not ask for HTML", async () => {
    const { url } = await startServer({ errorPage: "site.error" });

    const res = await fetch(`${url}/nope`);

    expect(await res.json()).toEqual({ ok: false, error: "notFound" });
  });

  it("passes the CSRF token of the session to a view", async () => {
    const session = createCookieSession({ secret: "test-secret" });
    const token = session.sign({ id: "usr_1", role: "member" });
    const tokenPage = page({
      access: "public",
      input: t.object({ limit: t.optional(t.nullable(t.int())) }),
      data: t.object({}),
      errors: {},
      uses: {},
      load: ({ ok }) => ok({}),
      view: (_page, { csrfToken }) => csrfToken,
      examples: [{ name: "renders", input: {}, expect: { data: {} } }],
    });
    const { url } = await startServer({
      contexts: { pages: { "site.token": tokenPage } },
      renderer: { render: (view) => String(view) },
      session,
      sessionCommands: undefined,
    });

    const res = await fetch(`${url}/site/token?limit=5`, {
      headers: { cookie: `${session.cookieName}=${token}` },
    });
    const anonymousRes = await fetch(`${url}/site/token`);

    expect(session.verifyCsrfToken(await res.text(), token)).toBe(true);
    expect(await anonymousRes.text()).toBe("null");
  });

  it.each<[string, Partial<AppOptions>, RegExp]>([
    ["an unknown command", { sessionCommands: { signIn: "accounts.nope" } }, /not a command/],
    [
      "a command without an actor",
      { sessionCommands: { signIn: "accounts.signOut" } },
      /must have a string "id" and "role"/,
    ],
    ["no session", { session: undefined }, /requires a session/],
    ["an unknown error page", { errorPage: "site.nope" }, /not a page/],
    ["a protected error page", { errorPage: "accounts.home" }, /access: "public"/],
  ])("fails at startup with %s", async (_case, options, message) => {
    await expect(startServer(options)).rejects.toThrow(message);
  });

  async function startServer(options: Partial<AppOptions> = {}): Promise<FuchsiaServer> {
    const dir = await mkdtemp(join(tmpdir(), "fuchsia-sign-in-"));
    tempDirs.push(dir);
    const homeTemplate = join(dir, "home.html");
    const errorTemplate = join(dir, "error.html");
    await writeFile(
      homeTemplate,
      '<form method="post" action="/rpc/accounts.signOut?redirect=/"><button>Sign out</button></form>',
    );
    await writeFile(errorTemplate, "<h1>{{ status }} {{ error }}</h1>");

    const server = await serve(app({
      contexts: {
        operations: { "accounts.signIn": createSignIn(), "accounts.signOut": createSignOut() },
        pages: {
          "accounts.home": page({
            access: roles.any("member"),
            input: t.object({}),
            data: t.object({}),
            errors: {},
            uses: {},
            load: ({ ok }) => ok({}),
            template: homeTemplate,
            examples: [{ name: "needs a session", input: {}, expect: { error: "unauthenticated" } }],
          }),
          "site.error": page({
            access: "public",
            input: t.object({ status: t.int(), error: t.string() }),
            data: t.object({ status: t.int(), error: t.string() }),
            errors: {},
            uses: {},
            load: ({ input, ok }) => ok(input),
            template: errorTemplate,
            examples: [
              {
                name: "shows the status",
                input: { status: 404, error: "notFound" },
                expect: { contains: "404" },
              },
            ],
          }),
        },
      },
      session: createCookieSession({ secret: "test-secret" }),
      sessionCommands: { signIn: "accounts.signIn", signOut: "accounts.signOut" },
      ...options,
    }), { port: 0 });
    activeServers.push(server);
    return server;
  }

  function createSignIn() {
    return command({
      access: "public",
      schema: {
        input: t.object({ password: t.string() }),
        output: t.object({ id: t.string(), role: t.literal("member") }),
        errors: { wrongPassword: t.object({}) },
      },
      uses: {},
      run({ input, ok, fail }) {
        if (input.password !== "correct") return fail.wrongPassword({});
        return ok({ id: "usr_1", role: "member" });
      },
      examples: [
        {
          name: "signs in",
          input: { password: "correct" },
          expect: { output: { id: "usr_1", role: "member" } },
        },
      ],
    });
  }

  function createSignOut() {
    return command({
      access: "public",
      schema: {
        input: t.object({}),
        output: t.object({}),
        errors: {},
      },
      uses: {},
      run: ({ ok }) => ok({}),
      examples: [{ name: "signs out", input: {}, expect: { output: {} } }],
    });
  }

  function postForm(
    url: string,
    fields: Record<string, string>,
    headers: Record<string, string> = {},
  ): Promise<Response> {
    return fetch(url, {
      method: "POST",
      headers: { "content-type": FORM, ...headers },
      body: new URLSearchParams(fields),
      redirect: "manual",
    });
  }

  function readCookie(res: Response): string {
    return res.headers.get("set-cookie")?.split(";")[0] ?? "";
  }
});
