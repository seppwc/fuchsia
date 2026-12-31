import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const FRAMEWORK = "fuchsiajs";
const PACKAGES = new URL("../packages/", import.meta.url);

test("no package installs a copy of fuchsiajs next to that of the app", () => {
  const packages = fs
    .readdirSync(PACKAGES)
    .map((directory) => JSON.parse(fs.readFileSync(new URL(`${directory}/package.json`, PACKAGES), "utf8")));

  const withOwnCopy = packages.filter(({ dependencies = {} }) => FRAMEWORK in dependencies);

  assert.deepEqual(withOwnCopy.map(({ name }) => name), []);
});
