import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const INTERNAL = "fuchsiajs/internal";
const PACKAGES = new URL("../packages/", import.meta.url);
/** They need exactly the same version of fuchsiajs. The others accept a range. */
const MAY_IMPORT_INTERNAL = ["core", "compiler", "cli"];

test("only the compiler and the CLI import fuchsiajs/internal", () => {
  const sources = fs
    .readdirSync(PACKAGES)
    .filter((name) => !MAY_IMPORT_INTERNAL.includes(name) && fs.existsSync(new URL(`${name}/src`, PACKAGES)))
    .flatMap((name) =>
      fs
        .readdirSync(new URL(`${name}/src`, PACKAGES), { recursive: true })
        .filter((path) => path.endsWith(".ts"))
        .map((path) => `${name}/src/${path}`),
    );

  const importers = sources.filter((path) =>
    fs.readFileSync(new URL(path, PACKAGES), "utf8").includes(INTERNAL),
  );

  assert.deepEqual(importers, []);
});
