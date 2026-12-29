import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCommand } from "../../testing/run-command";
import { OpenApiCommand } from "./openapi-command";

const MINIMAL_APP = join(__dirname, "../../../test/fixtures/minimal-app");

describe("fuchsia openapi", () => {
  it("describes the project, with the name in its package.json", async () => {
    const { exitCode, stdout } = await runCommand(new OpenApiCommand(), [], MINIMAL_APP);

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      info: { title: "minimal-app" },
      paths: { "/rpc/greeting.sayHello": {} },
    });
  });
});
