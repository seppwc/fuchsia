import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@fuchsiajs/cli",
    environment: "node",
  },
});
