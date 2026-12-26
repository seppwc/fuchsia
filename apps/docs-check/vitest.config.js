import { defineConfig } from "vitest/config";

const APP_CHECK_TIMEOUT_MS = 60_000;

export default defineConfig({
  test: {
    name: "docs-check",
    environment: "node",
    testTimeout: APP_CHECK_TIMEOUT_MS,
  },
});
