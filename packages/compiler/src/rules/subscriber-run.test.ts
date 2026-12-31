import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkProject, thinRunRule, type Diagnostic } from "../index";

const CORE_ENTRY = resolve(__dirname, "../../../core/src/index.ts");

describe("thin-run in a subscriber", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ["for (const line of payload.lines) await uses.log.add(line);", "Loops are not allowed"],
    ["await uses.log.add(payload.id + payload.id);", "Arithmetic operations are not allowed"],
    ["if (payload.id) await uses.log.add(payload.id);", "An if statement may only return or throw"],
    ["if (payload.id) return; else await uses.log.add('');", "An if statement may only return"],
  ])("warns until 1.0.0 about %s", (body, message) => {
    const diagnostics = checkRun(body);

    expect(diagnostics).toEqual([
      expect.objectContaining({
        rule: "thin-run",
        severity: "warning",
        failsFrom: "1.0.0",
        message: expect.stringContaining(message),
      }),
    ]);
  });

  it.each(["if (!payload.id) return;", 'if (!payload.id) { throw new Error("Try again"); }'])(
    "lets it stop early with %s",
    (guard) => {
      const diagnostics = checkRun(`${guard}\nawait uses.log.add(payload.id);`);

      expect(diagnostics).toEqual([]);
    },
  );

  function checkRun(body: string): Diagnostic[] {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-subscriber-run-"));
    tempDirs.push(projectDir);
    const compilerOptions = {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      skipLibCheck: true,
      paths: { fuchsiajs: [CORE_ENTRY] },
    };
    const files = {
      "tsconfig.json": JSON.stringify({ compilerOptions, include: ["src"] }),
      "src/contexts/audit/subscribers/log-order.subscriber.ts": subscriberSource(body),
    };
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(projectDir, path)), { recursive: true });
      writeFileSync(join(projectDir, path), content);
    }
    return checkProject(projectDir, { rules: [thinRunRule] });
  }

  function subscriberSource(body: string): string {
    return `
      import { event, subscriber, t, writePort } from "fuchsiajs";
      const Placed = event("Placed", t.object({ id: t.string(), lines: t.array(t.string()) }));
      const Log = writePort<{ add(line: string): Promise<void> }>("Log");
      export const logOrder = subscriber({
        on: Placed,
        uses: { log: Log },
        async run({ event: { payload }, uses }) {
          ${body}
        },
      });
    `;
  }
});
