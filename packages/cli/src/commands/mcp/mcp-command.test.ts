import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { afterEach, describe, expect, it } from "vitest";
import { CliProcess } from "./cli-process";

const CLI_PACKAGE_ROOT = resolve(__dirname, "../../..");
const BIN_PATH = join(CLI_PACKAGE_ROOT, "dist/bin.mjs");
const OPERATION_PATH =
  "src/contexts/greeting/operations/say-hello.op.ts";
const TEST_TIMEOUT_MS = 30_000;

interface ToolReply {
  readonly result: {
    readonly content: readonly [{ readonly text: string }];
    readonly isError?: boolean;
  };
}

describe("fuchsia mcp", { timeout: TEST_TIMEOUT_MS }, () => {
  const tempDirs: string[] = [];
  const servers: ChildProcessWithoutNullStreams[] = [];

  afterEach(() => {
    for (const server of servers.splice(0)) {
      server.kill();
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("checks the current code after a file changed between two calls", async () => {
    const projectDir = createProject();
    const callTool = startServer(projectDir);

    const before = await callTool("fuchsia_check");
    replaceInOperation(projectDir, '"Hello, Fuchsia"', '"Goodbye"');
    const after = await callTool("fuchsia_check");

    expect(JSON.parse(before.result.content[0].text)).toMatchObject({
      ok: true,
    });
    expect(JSON.parse(after.result.content[0].text)).toMatchObject({
      ok: false,
      diagnostics: [],
      examples: { failures: [{ exampleName: "greets by name" }] },
    });
  });

  it("describes the operations, whatever their modules print", async () => {
    const projectDir = createProject();
    appendFileSync(
      join(projectDir, OPERATION_PATH),
      '\nconsole.log("operation loaded");\n',
    );
    const callTool = startServer(projectDir);

    const { result } = await callTool("fuchsia_schema");

    expect(result.content[0].text).toBe(`type Api = {
  greeting: {
    sayHello: {
      input: {
        name: string;
      };
      output: {
        greeting: string;
      };
      errors: {};
    };
  };
};`);
  });

  it("reports why the project could not be loaded", async () => {
    const projectDir = createProject();
    appendFileSync(
      join(projectDir, OPERATION_PATH),
      '\nthrow new Error("no database");\n',
    );
    const callTool = startServer(projectDir);

    const { result } = await callTool("fuchsia_schema");

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("no database");
  });

  it("creates a definition in its folder", async () => {
    const projectDir = createProject();
    const callTool = startServer(projectDir);

    const { result } = await callTool("fuchsia_new", {
      kind: "port",
      name: "greeting/clock",
    });

    const createdFile = "src/contexts/greeting/ports/clock.ts";
    expect(JSON.parse(result.content[0].text)).toEqual({
      createdFiles: [createdFile],
    });
    expect(existsSync(join(projectDir, createdFile))).toBe(true);
  });

  it.each([
    [{ kind: "app", name: "desk" }, "kind must be one of: context, aggregate"],
    [{ kind: "port" }, "name must be a string."],
    [{ kind: "port", name: "../../clock" }, "Invalid"],
  ])("rejects fuchsia_new with %j", async (toolArguments, message) => {
    const callTool = startServer(createProject());

    const { result } = await callTool("fuchsia_new", toolArguments);

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain(message);
  });

  it("explains the conventions", async () => {
    const callTool = startServer(createProject());

    const { result } = await callTool("fuchsia_guide");

    expect(result.content[0].text).toContain("## Where code goes");
  });

  it("stops a command that does not finish", async () => {
    const projectDir = createProject();
    appendFileSync(join(projectDir, OPERATION_PATH), "\nwhile (true) {}\n");

    const running = new CliProcess(BIN_PATH, 1_500).run(["openapi"], projectDir);

    await expect(running).rejects.toThrow(
      '"fuchsia openapi" did not finish in 1500 ms.',
    );
  });

  function startServer(projectDir: string) {
    const server = spawn(process.execPath, [BIN_PATH, "mcp"], {
      cwd: projectDir,
    });
    servers.push(server);
    const replies = createInterface({ input: server.stdout })[
      Symbol.asyncIterator
    ]();

    return async (
      name: string,
      toolArguments: Readonly<Record<string, unknown>> = {},
    ): Promise<ToolReply> => {
      const message = {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: toolArguments },
      };
      server.stdin.write(`${JSON.stringify(message)}\n`);
      return JSON.parse((await replies.next()).value) as ToolReply;
    };
  }

  function replaceInOperation(
    projectDir: string,
    search: string,
    replacement: string,
  ): void {
    const path = join(projectDir, OPERATION_PATH);
    const source = readFileSync(path, "utf8");
    writeFileSync(path, source.replace(search, replacement), "utf8");
  }

  function createProject(): string {
    const projectDir = mkdtempSync(join(tmpdir(), "fuchsia-mcp-test-"));
    tempDirs.push(projectDir);
    cpSync(join(CLI_PACKAGE_ROOT, "test/fixtures/minimal-app"), projectDir, {
      recursive: true,
    });
    rmSync(join(projectDir, "src/server.ts"));
    mkdirSync(join(projectDir, "node_modules"), { recursive: true });
    symlinkSync(
      resolve(CLI_PACKAGE_ROOT, "../core"),
      join(projectDir, "node_modules/fuchsiajs"),
      "dir",
    );
    return projectDir;
  }
});
