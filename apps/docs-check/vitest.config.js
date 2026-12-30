import { configDefaults, defineConfig } from "vitest/config";

const APP_CHECK_TIMEOUT_MS = 60_000;

export default defineConfig({
  test: {
    name: "docs-check",
    environment: "node",
    // The generated apps have tests for the test runner of Node.js.
    exclude: [...configDefaults.exclude, ".apps/**"],
    testTimeout: APP_CHECK_TIMEOUT_MS,
  },
});
