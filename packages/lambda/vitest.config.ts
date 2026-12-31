import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "@onacea/lambda",
    environment: "node",
  },
});
