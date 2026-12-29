import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { app, serve, type FuchsiaServer } from "../../index";

describe("caching of public files", () => {
  let publicDir: string;
  let server: FuchsiaServer;

  beforeEach(async () => {
    publicDir = await mkdtemp(join(tmpdir(), "fuchsia-caching-"));
    await writeFile(join(publicDir, "styles.css"), "body {}");
    server = await serve(app({ contexts: {}, publicDir }), { port: 0 });
  });

  afterEach(async () => {
    await server.close();
    await rm(publicDir, { recursive: true });
  });

  it.each([
    { sent: "the tag", toHeader: (tag: string) => tag },
    { sent: "a weak tag", toHeader: (tag: string) => `W/${tag}` },
    { sent: "several tags", toHeader: (tag: string) => `"other", ${tag}` },
  ])("answers $sent of an unchanged file with an empty 304", async ({ toHeader }) => {
    const first = await requestStyles();
    const second = await requestStyles(toHeader(first.headers.get("etag")!));

    expect(first.headers.get("cache-control")).toBe("no-cache");
    expect(second.status).toBe(304);
    expect(second.headers.get("etag")).toBe(first.headers.get("etag"));
    expect(await second.text()).toBe("");
  });

  it("sends a changed file again", async () => {
    const first = await requestStyles();
    await writeFile(join(publicDir, "styles.css"), "main {}");

    const second = await requestStyles(first.headers.get("etag")!);

    expect(second.status).toBe(200);
    expect(await second.text()).toBe("main {}");
  });

  it("does not let browsers keep a missing file", async () => {
    const response = await fetch(`${server.url}/public/missing.css`);

    expect(response.status).toBe(404);
    expect(response.headers.has("etag")).toBe(false);
  });

  function requestStyles(knownTag?: string): Promise<Response> {
    return fetch(`${server.url}/public/styles.css`, {
      headers: knownTag === undefined ? {} : { "if-none-match": knownTag },
    });
  }
});
