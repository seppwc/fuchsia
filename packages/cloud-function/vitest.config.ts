import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@onacea/cloud-function",
    environment: "node",
  },
});
