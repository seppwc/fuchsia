import { describe, expect, it } from "vitest";
import { SiteLayout } from "./site-layout";

describe("SiteLayout", () => {
  it.each([
    ["index.page.ts", "index"],
    ["about-us.page.mjs", "aboutUs"],
  ])("names the page in %s", (path, name) => {
    expect(SiteLayout.classify(path)).toEqual({
      kind: "entry",
      entry: "page",
      name,
      exportName: name,
    });
  });

  it.each(["about.html", "about.page.test.ts", "components/header.ts"])(
    "does not expose %s",
    (path) => {
      expect(SiteLayout.classify(path)).toEqual({ kind: "support" });
    },
  );

  it.each([
    ["aboutUs.page.ts", "<name>.page.ts"],
    ["about.ts", "<name>.page.ts"],
    ["company/about.page.ts", "<name>.page.ts"],
    ["new.page.ts", '"new" cannot be an export name'],
    ["rpc.page.ts", '"/rpc" belongs to the framework'],
    ["openapi.page.ts", '"/openapi" belongs to the framework'],
    ["public.page.ts", '"/public" belongs to the framework'],
  ])("rejects %s", (path, reason) => {
    expect(SiteLayout.classify(path)).toEqual({
      kind: "misplaced",
      reason: expect.stringContaining(reason),
    });
  });
});
