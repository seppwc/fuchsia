import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkApp } from "./check-app.js";
import { createDocumentedApp } from "./documented-app.js";

const REFERENCE_PAGES = [
  "building-blocks/domain",
  "building-blocks/guards-and-ports",
  "building-blocks/layout",
  "building-blocks/contracts",
  "building-blocks/operations",
  "building-blocks/pages",
  "building-blocks/subscribers",
  "production/cloud-function",
  "production/lambda",
  "http/server",
  "security/rate-limits",
  "testing",
];
const SUPPORT_DESK = ["tutorials/support-desk"];
const POSTGRES = [...SUPPORT_DESK, "tutorials/postgres"];
const OUTBOX = [...POSTGRES, "tutorials/outbox"];

describe("apps in the documentation", () => {
  it.each([
    ["getting-started", ["getting-started"]],
    ["reference", REFERENCE_PAGES],
    ["support-desk", SUPPORT_DESK],
    ["sign-in", ["tutorials/sign-in"]],
    ["postgres", POSTGRES],
    ["mongodb", [...SUPPORT_DESK, "tutorials/mongodb"]],
    ["bulk-changes", [...POSTGRES, "tutorials/bulk-changes"]],
    ["redis", [...POSTGRES, "tutorials/redis"]],
    ["files", [...SUPPORT_DESK, "tutorials/files"]],
    ["scheduled-work", [...POSTGRES, "tutorials/bulk-changes", "tutorials/scheduled-work"]],
    ["webhooks", [...POSTGRES, "tutorials/webhooks"]],
    ["outbox", OUTBOX],
    ["custom-outbox", [...SUPPORT_DESK, "tutorials/custom-outbox"]],
    ["aws-sns-sqs", [...OUTBOX, "tutorials/aws-sns-sqs"]],
    ["gcp-pubsub", [...OUTBOX, "tutorials/gcp-pubsub"]],
  ])("%s passes fuchsia check", async (name, pages) => {
    const appDir = createDocumentedApp(name, pages);

    const { diagnostics, examples } = await checkApp(appDir);

    expect(diagnostics.map(({ file, line, message }) => `${file}:${line} ${message}`)).toEqual([]);
    expect(examples.failures).toEqual([]);
    expect(examples.passed).toBeGreaterThan(0);
  });
});

describe("examples/support-desk", () => {
  it("passes fuchsia check", async () => {
    const appDir = fileURLToPath(new URL("../../examples/support-desk", import.meta.url));

    const { diagnostics, examples } = await checkApp(appDir);

    expect(diagnostics).toEqual([]);
    expect(examples.failures).toEqual([]);
    expect(examples.passed).toBeGreaterThan(0);
  });
});
