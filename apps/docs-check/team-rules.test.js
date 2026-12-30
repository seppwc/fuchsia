import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";
import { checkApp } from "./check-app.js";
import { createDocumentedApp } from "./documented-app.js";

it("runs the rules and the rule test in the documentation", async () => {
  const appDir = createDocumentedApp("team-rules", ["getting-started", "tools/team-rules"]);

  const { diagnostics } = await checkApp(appDir);
  const ruleTest = spawnSync(process.execPath, ["--test", "rules/no-moment/no-moment.test.ts"], {
    cwd: appDir,
    encoding: "utf8",
    env: { ...process.env, NODE_TEST_CONTEXT: undefined },
  });

  expect(diagnostics.map(({ rule, message }) => `${rule}: ${message}`)).toEqual([
    'acme/commands-need-a-user: Anyone can call the command "issueInvoice".',
  ]);
  expect(ruleTest).toMatchObject({ status: 0, stdout: expect.stringMatching(/pass 2\b/) });
});
