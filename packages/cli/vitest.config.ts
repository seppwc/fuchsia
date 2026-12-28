import { defineConfig } from "vitest/config";

// `fuchsia check` type-checks a whole project, which can exceed Vitest's 5s default on a busy CI runner.
const PROJECT_CHECK_TIMEOUT_MS = 30_000;

export default defineConfig({
  test: {
    name: "@fuchsiajs/cli",
    environment: "node",
    testTimeout: PROJECT_CHECK_TIMEOUT_MS,
  },
});
