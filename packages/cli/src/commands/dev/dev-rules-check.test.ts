import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CliSession, createMinimalApp } from "../../testing/cli-session";

const TEST_TIMEOUT_MS = 40_000;
const RESTART_TIMEOUT_MS = 15_000;
const CLOCK_PATH = "src/contexts/greeting/domain/clock.ts";
const LISTENING = "Listening on";
const RULES_PASS = '[onacea check] The rules pass. Run "onacea check" to run the examples too.\n';

describe("the rules in onacea dev", () => {
  const projectDirs: string[] = [];
  const sessions: CliSession[] = [];

  afterEach(async () => {
    await Promise.all(sessions.splice(0).map((session) => session.stop()));
    for (const dir of projectDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports a problem and still restarts the app, and says when it is fixed", async () => {
    const projectDir = createProject();
    const session = startDev(projectDir);
    await session.readUntil(LISTENING);

    writeClock(projectDir, "export const now = () => Date.now();\n");
    const problem = await session.readUntil("[onacea check]   fix: ");
    await vi.waitFor(() => expect(countStarts(session)).toBe(2), { timeout: RESTART_TIMEOUT_MS });
    writeClock(projectDir, "export const now = 0;\n");
    await session.readUntil(RULES_PASS);

    expect(problem).toMatch(/^\[onacea check\] .*clock\.ts:1:\d+ \[no-domain-io\]/m);
  }, TEST_TIMEOUT_MS);

  it("reports a config file that it cannot read, without restarting the app", async () => {
    const projectDir = createProject();
    const session = startDev(projectDir);
    await session.readUntil(LISTENING);

    writeFileSync(join(projectDir, "onacea.config.json"), '{ "rule": {} }', "utf8");

    const afterChange = await session.readUntil('there is no option "rule"');
    expect(afterChange).not.toContain("Reloading");
  }, TEST_TIMEOUT_MS);

  it("does not check the rules with --no-check", async () => {
    const projectDir = createProject();
    writeFileSync(join(projectDir, "onacea.config.json"), '{ "rule": {} }', "utf8");
    const checked = startDev(projectDir);
    const unchecked = startDev(projectDir, "--no-check");

    await checked.readUntil("[onacea check]");
    await unchecked.readUntil(LISTENING);

    expect(unchecked.output).not.toContain("[onacea check]");
  }, TEST_TIMEOUT_MS);

  function countStarts({ output }: CliSession): number {
    return output.split(LISTENING).length - 1;
  }

  function writeClock(projectDir: string, source: string): void {
    const path = join(projectDir, CLOCK_PATH);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source, "utf8");
  }

  function createProject(): string {
    const projectDir = createMinimalApp();
    projectDirs.push(projectDir);
    return projectDir;
  }

  function startDev(projectDir: string, ...switches: readonly string[]): CliSession {
    const session = new CliSession(projectDir, ["dev", ...switches]);
    sessions.push(session);
    return session;
  }
});
