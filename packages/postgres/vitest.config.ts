import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@fuchsiajs/postgres",
    environment: "node",
  },
});
