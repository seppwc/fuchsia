import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@fuchsiajs/cloud-function",
    environment: "node",
  },
});
