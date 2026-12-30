import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CliSession, createMinimalApp } from "../../../testing/cli-session";

const TEST_TIMEOUT_MS = 40_000;
const OPERATION_PATH = "src/contexts/greeting/operations/say-hello.op.ts";
const WAITING = "Watching for changes...";

describe("fuchsia check --watch", () => {
  const projectDirs: string[] = [];
  const sessions: CliSession[] = [];

  afterEach(async () => {
    await Promise.all(sessions.splice(0).map((session) => session.stop()));
    for (const dir of projectDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs changed examples again, also after they failed", async () => {
    const projectDir = createProject();
    const session = startWatching(projectDir);
    expect(await session.readUntil(WAITING)).toContain("Check passed: 1/1 examples passed");

    replaceInOperation(projectDir, "`Hello, ${input.name}`", "`Bye, ${input.name}`");
    expect(await session.readUntil(WAITING)).toContain("greeting.sayHello (");

    replaceInOperation(projectDir, "`Bye, ${input.name}`", "`Hello, ${input.name}`");
    expect(await session.readUntil(WAITING)).toContain("Check passed: 1/1 examples passed");
  }, TEST_TIMEOUT_MS);

  it.each([
    ["fuchsia.config.json", '{ "rules": { "thin-run": "off" } }', '"thin-run" is off'],
    ["rules/broken.rule.ts", "export {};", "must export at least one rule()"],
  ])("notices %s when it is created", async (path, source, expected) => {
    const projectDir = createProject();
    const session = startWatching(projectDir);
    await session.readUntil(WAITING);

    mkdirSync(dirname(join(projectDir, path)), { recursive: true });
    writeFileSync(join(projectDir, path), source, "utf8");

    expect(await session.readUntil(expected)).toContain(expected);
  }, TEST_TIMEOUT_MS);

  it("replaces a check that never finishes when a file changes", async () => {
    const projectDir = createProject();
    const endless = 'console.log("stuck"); while (true) {}\n';
    const operation = readFileSync(join(projectDir, OPERATION_PATH), "utf8");
    writeFileSync(join(projectDir, OPERATION_PATH), operation + endless, "utf8");
    const session = startWatching(projectDir);
    await session.readUntil("stuck");

    replaceInOperation(projectDir, endless, "");

    expect(await session.readUntil(WAITING)).toContain("Check passed: 1/1 examples passed");
  }, TEST_TIMEOUT_MS);

  it("exits with success when it is stopped", async () => {
    const session = startWatching(createProject());
    await session.readUntil(WAITING);

    expect(await session.stop()).toBe(0);
  }, TEST_TIMEOUT_MS);

  function createProject(): string {
    const projectDir = createMinimalApp();
    projectDirs.push(projectDir);
    return projectDir;
  }

  function startWatching(projectDir: string): CliSession {
    const session = new CliSession(projectDir, ["check", "--watch"]);
    sessions.push(session);
    return session;
  }

  function replaceInOperation(projectDir: string, before: string, after: string): void {
    const path = join(projectDir, OPERATION_PATH);
    writeFileSync(path, readFileSync(path, "utf8").replace(before, () => after), "utf8");
  }
});
