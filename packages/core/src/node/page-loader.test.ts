import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadPages } from "./page-loader";

const PAGE = `{ kind: "page", access: "public", template: "./page.html", examples: [] }`;

describe("loadPages", () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("loads pages by name, with templates next to them", async () => {
    const pagesDir = await createPagesDir({
      "index.page.mjs": `export const index = ${PAGE};`,
      "about-us.page.mjs": `export const aboutUs = ${PAGE};`,
      "page.html": "<h1>Page</h1>",
      "components/header.mjs": "export const header = 1;",
    });

    const pages = await loadPages(pagesDir);

    expect(Object.keys(pages)).toEqual(["aboutUs", "index"]);
    expect(pages.index?.template).toBe(join(pagesDir, "page.html"));
  });

  it("rejects a file that is not a page, instead of skipping it", async () => {
    const pagesDir = await createPagesDir({ "about.mjs": "export {};" });

    await expect(loadPages(pagesDir)).rejects.toThrow("Unexpected file");
  });

  it("rejects a directory that does not exist", async () => {
    await expect(loadPages("/does/not/exist")).rejects.toThrow("does not exist");
  });

  async function createPagesDir(files: Record<string, string>): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "fuchsia-pages-"));
    tempDirs.push(dir);
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), content, "utf8");
    }
    return dir;
  }
});
