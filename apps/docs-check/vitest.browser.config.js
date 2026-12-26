import { defineConfig } from "vitest/config";

const BROWSER_TIMEOUT_MS = 60_000;

export default defineConfig({
  test: {
    name: "browser",
    environment: "node",
    include: ["*.browser.js"],
    testTimeout: BROWSER_TIMEOUT_MS,
    hookTimeout: BROWSER_TIMEOUT_MS,
  },
});
