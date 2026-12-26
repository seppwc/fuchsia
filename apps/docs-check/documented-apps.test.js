import { fileURLToPath } from "node:url";
import { CheckCommand } from "@fuchsiajs/cli";
import { describe, expect, it } from "vitest";
import { createDocumentedApp } from "./documented-app.js";

const API_PAGES = [
  "core/domain",
  "core/guards-and-ports",
  "core/layout",
  "core/operations",
  "core/pages",
  "core/policies",
  "core/server",
  "testing/examples",
];
const SUPPORT_DESK = ["tutorials/support-desk"];
const POSTGRES = [...SUPPORT_DESK, "tutorials/postgres"];
const OUTBOX = [...POSTGRES, "tutorials/outbox"];

describe("apps in the documentation", () => {
  it.each([
    ["getting-started", ["getting-started"]],
    ["api", API_PAGES],
    ["support-desk", SUPPORT_DESK],
    ["sign-in", ["tutorials/sign-in"]],
    ["postgres", POSTGRES],
    ["mongodb", [...SUPPORT_DESK, "tutorials/mongodb"]],
    ["redis", [...POSTGRES, "tutorials/redis"]],
    ["outbox", OUTBOX],
    ["custom-outbox", [...SUPPORT_DESK, "tutorials/custom-outbox"]],
    ["aws-sns-sqs", [...OUTBOX, "tutorials/aws-sns-sqs"]],
    ["gcp-pubsub", [...OUTBOX, "tutorials/gcp-pubsub"]],
  ])("%s passes fuchsia check", async (name, pages) => {
    const appDir = createDocumentedApp(name, pages);

    const { exitCode, stdout, stderr } = await runCheck(appDir);

    expect(exitCode, stderr).toBe(0);
    expect(stdout).toMatch(/^Check passed: [1-9]/);
  });
});

describe("examples/support-desk", () => {
  it("passes fuchsia check", async () => {
    const appDir = fileURLToPath(new URL("../../examples/support-desk", import.meta.url));

    const { exitCode, stdout, stderr } = await runCheck(appDir);

    expect(exitCode, stderr).toBe(0);
    expect(stdout).toMatch(/^Check passed: [1-9]/);
  });
});

async function runCheck(projectRoot) {
  let stdout = "";
  let stderr = "";
  const exitCode = await new CheckCommand().run([], {
    projectRoot,
    stdout: { write: (text) => (stdout += text) },
    stderr: { write: (text) => (stderr += text) },
  });
  return { exitCode, stdout, stderr };
}
