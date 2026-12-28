import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  app,
  adapter,
  defineRoles,
  page,
  readPort,
  serve,
  t,
  type FuchsiaServer,
  type Renderer,
} from "../../index";

const roles = defineRoles("staff");

const GreetingPort = readPort<{
  prefix(): Promise<string>;
}>("GreetingPort");

interface CustomVNode {
  readonly tag: string;
  readonly body: string;
}

describe("serve pages and /public/*", () => {
  const activeServers: FuchsiaServer[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (activeServers.length > 0) {
      const server = activeServers.pop();
      if (server) {
        await server.close();
      }
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });

  it("serves a template page through the public exports", async () => {
    const server = await startPageServer();

    const res = await fetch(`${server.url}/site/hello?name=Ada`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(html).toBe("<main><h1>Hello, Ada</h1></main>");
  });

  it.each([
    ["/", "<h1>Home</h1>"],
    ["/about-us", "<h1>About us</h1>"],
  ])("serves the site page at %s", async (path, html) => {
    const server = await startSiteServer();

    const res = await fetch(`${server.url}${path}`);

    expect(res.status).toBe(200);
    expect(await res.text()).toBe(html);
  });

  it.each(["/index", "/aboutUs", "/about-us/", "/unknown"])(
    "answers 404 at %s, which is not the URL of a page",
    async (path) => {
      const server = await startSiteServer();

      const res = await fetch(`${server.url}${path}`);

      expect(res.status).toBe(404);
    },
  );

  it("serves a custom Renderer<View> page when authenticated", async () => {
    const server = await startPageServer();

    const res = await fetch(`${server.url}/admin/summary?count=3`, {
      headers: { "x-actor": "staff" },
    });
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(html).toBe("<section>Count: 3</section>");
  });

  it("returns 401 when requesting a protected page without authentication", async () => {
    const server = await startPageServer();

    const res = await fetch(`${server.url}/admin/summary?count=3`);

    expect(res.status).toBe(401);
  });

  it("answers HEAD like GET, without a body", async () => {
    const server = await startPageServer();

    const res = await fetch(`${server.url}/site/hello?name=Ada`, { method: "HEAD" });
    const body = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(body).toBe("");
  });

  it.each([
    {
      path: "/public/styles.css",
      expectedContentType: "text/css",
      expectedBody: "body { color: fuchsia; }",
    },
    {
      path: "/public/nested/app.js",
      expectedContentType: "application/javascript",
      expectedBody: 'console.log("ok");',
    },
  ])(
    "serves /public/* file $path with matching content-type",
    async ({ path, expectedContentType, expectedBody }) => {
      const server = await startPublicFileServer();

      const res = await fetch(`${server.url}${path}`);
      const text = await res.text();

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain(expectedContentType);
      expect(text).toBe(expectedBody);
    },
  );

  it.each([
    "/public/%2e%2e/secret.txt",
    "/public/..%5csecret.txt",
  ])("blocks path traversal on %s", async (traversalPath) => {
    const server = await startPublicFileServer();

    const res = await fetch(`${server.url}${traversalPath}`);
    const body = await res.text();

    expect(res.status).not.toBe(200);
    expect(body).not.toContain("TOP_SECRET");
  });

  it("returns 404 for missing /public/* files", async () => {
    const server = await startPublicFileServer();

    const res = await fetch(`${server.url}/public/missing.css`);

    expect(res.status).toBe(404);
  });

  it("discovers and serves pages from a contexts directory", async () => {
    const root = await createTempDir();
    const pagesDir = join(root, "site-info", "pages");
    await mkdir(pagesDir, { recursive: true });
    await writeFile(
      join(pagesDir, "welcome-page.page.mjs"),
      `export const welcomePage = {
  kind: "page",
  access: "public",
  input: { parse: (v) => ({ ok: true, value: v }), toIr: () => ({ kind: "object", fields: {} }) },
  data: { parse: (v) => ({ ok: true, value: v }), toIr: () => ({ kind: "object", fields: { user: { kind: "string" } } }) },
  errors: {},
  uses: {},
  template: "./welcome.html",
  load: ({ input, ok }) => ok({ user: input.user ?? "Guest" }),
  examples: [],
};`,
      "utf8",
    );
    await writeFile(join(pagesDir, "welcome.html"), "<p>Welcome {{ user }}</p>", "utf8");

    const server = await serve(app({ contexts: pathToFileURL(root) }), { port: 0 });
    activeServers.push(server);

    const res = await fetch(`${server.url}/site-info/welcome-page?user=Grace`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(html).toBe("<p>Welcome Grace</p>");
  });

  async function startPageServer(): Promise<FuchsiaServer> {
    const templatePath = join(await createTempDir(), "hello.html");
    await writeFile(templatePath, "<main><h1>{{ greeting }}</h1></main>", "utf8");

    const helloPage = page({
      access: "public",
      input: t.object({ name: t.string() }),
      data: t.object({ greeting: t.string() }),
      errors: {},
      uses: { greetings: GreetingPort },
      template: templatePath,
      async load({ input, uses, ok }) {
        const prefix = await uses.greetings.prefix();
        return ok({ greeting: `${prefix}, ${input.name}` });
      },
      examples: [
        {
          name: "renders greeting",
          input: { name: "Ada" },
          actor: null,
          given: { greetings: { prefix: "Hello" } },
          expect: { contains: "Hello, Ada" },
        },
      ],
    });

    const summaryPage = page({
      access: roles.any("staff"),
      input: t.object({ count: t.int().min(1) }),
      data: t.object({ title: t.string() }),
      errors: {},
      uses: {},
      view: (data): CustomVNode => ({ tag: "section", body: data.title }),
      load: ({ input, ok }) => ok({ title: `Count: ${input.count}` }),
      examples: [
        {
          name: "renders custom view",
          input: { count: 2 },
          actor: { id: "s1", role: "staff" },
          expect: { contains: "<section>Count: 2</section>" },
        },
      ],
    });

    const customRenderer: Renderer<CustomVNode> = {
      render: (node) => `<${node.tag}>${node.body}</${node.tag}>`,
    };

    const server = await serve(app({
      contexts: {
        pages: { "site.hello": helloPage, "admin.summary": summaryPage },
      },
      adapters: [adapter(GreetingPort, { prefix: async () => "Hello" })],
      renderer: customRenderer,
      authenticate: (call) => {
        if (call.headers?.["x-actor"] === "staff") {
          return { id: "s1", role: "staff" };
        }
        return null;
      },
    }), { port: 0 });
    activeServers.push(server);
    return server;
  }

  async function startSiteServer(): Promise<FuchsiaServer> {
    const titled = (title: string) =>
      page({
        access: "public",
        input: t.object({}),
        data: t.object({}),
        errors: {},
        uses: {},
        load: ({ ok }) => ok({}),
        view: () => `<h1>${title}</h1>`,
        examples: [{ name: "loads", input: {}, expect: { data: {} } }],
      });
    const server = await serve(app({
      contexts: {},
      pages: { index: titled("Home"), aboutUs: titled("About us") },
      renderer: { render: (html: string) => html },
    }), { port: 0 });
    activeServers.push(server);
    return server;
  }

  async function startPublicFileServer(): Promise<FuchsiaServer> {
    const root = await createTempDir();
    const publicDir = join(root, "public");
    await mkdir(join(publicDir, "nested"), { recursive: true });
    await writeFile(join(publicDir, "styles.css"), "body { color: fuchsia; }", "utf8");
    await writeFile(join(publicDir, "nested", "app.js"), 'console.log("ok");', "utf8");
    await writeFile(join(root, "secret.txt"), "TOP_SECRET", "utf8");

    const server = await serve(app({
      contexts: {},
      publicDir,
    }), { port: 0 });
    activeServers.push(server);
    return server;
  }

  async function createTempDir(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "fuchsia-page-srv-"));
    tempDirs.push(dir);
    return dir;
  }
});
