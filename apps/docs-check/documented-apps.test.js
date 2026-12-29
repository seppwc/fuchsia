import { fileURLToPath } from "node:url";
import { ProjectChecker } from "@fuchsiajs/cli";
import { describe, expect, it } from "vitest";
import { createDocumentedApp } from "./documented-app.js";

const API_PAGES = [
  "core/cloud-function",
  "core/domain",
  "core/guards-and-ports",
  "core/lambda",
  "core/layout",
  "core/operations",
  "core/pages",
  "core/subscribers",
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
    ["bulk-changes", [...POSTGRES, "tutorials/bulk-changes"]],
    ["redis", [...POSTGRES, "tutorials/redis"]],
    ["files", [...SUPPORT_DESK, "tutorials/files"]],
    ["scheduled-work", [...POSTGRES, "tutorials/bulk-changes", "tutorials/scheduled-work"]],
    ["outbox", OUTBOX],
    ["custom-outbox", [...SUPPORT_DESK, "tutorials/custom-outbox"]],
    ["aws-sns-sqs", [...OUTBOX, "tutorials/aws-sns-sqs"]],
    ["gcp-pubsub", [...OUTBOX, "tutorials/gcp-pubsub"]],
  ])("%s passes fuchsia check", async (name, pages) => {
    const appDir = createDocumentedApp(name, pages);

    const { diagnostics, examples } = await new ProjectChecker(appDir).check();

    expect(diagnostics.map(({ file, line, message }) => `${file}:${line} ${message}`)).toEqual([]);
    expect(examples.failures).toEqual([]);
    expect(examples.passed).toBeGreaterThan(0);
  });
});

describe("examples/support-desk", () => {
  it("passes fuchsia check", async () => {
    const appDir = fileURLToPath(new URL("../../examples/support-desk", import.meta.url));

    const { diagnostics, examples } = await new ProjectChecker(appDir).check();

    expect(diagnostics).toEqual([]);
    expect(examples.failures).toEqual([]);
    expect(examples.passed).toBeGreaterThan(0);
  });
});
