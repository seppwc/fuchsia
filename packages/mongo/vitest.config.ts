import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@fuchsiajs/mongo",
    environment: "node",
    globalSetup: "./src/testing/replica-set.ts",
  },
});
