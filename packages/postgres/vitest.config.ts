import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@onacea/postgres",
    environment: "node",
  },
});
