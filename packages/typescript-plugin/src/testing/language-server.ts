import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import type ts from "typescript";

const TSSERVER_PATH = createRequire(__filename).resolve("typescript/lib/tsserver.js");

/** The language server that editors use, with the plugins that a project has installed. */
export class LanguageServer {
  private readonly process: ChildProcess;
  private readonly pending = new Map<number, (response: ts.server.protocol.Response) => void>();
  private lastSequence = 0;

  constructor(projectRoot: string) {
    const args = [TSSERVER_PATH, "--pluginProbeLocations", projectRoot];
    this.process = spawn(process.execPath, args, {
      cwd: projectRoot,
      stdio: ["pipe", "pipe", "inherit"],
    });
    if (!this.process.stdout) {
      throw new Error("The language server has no output.");
    }
    createInterface({ input: this.process.stdout }).on("line", (line) => this.receive(line));
  }

  /** Opens a file with the text of the editor, which can differ from the one on disk. */
  open(file: string, fileContent: string): void {
    this.send("open", { file, fileContent });
  }

  async findProblems(file: string): Promise<readonly ts.server.protocol.Diagnostic[]> {
    const sequence = this.send("semanticDiagnosticsSync", { file });
    const { success, message, body } = await new Promise<ts.server.protocol.Response>((resolve) =>
      this.pending.set(sequence, resolve),
    );
    if (!success) {
      throw new Error(message);
    }
    return body;
  }

  stop(): void {
    this.process.kill();
  }

  private send(command: string, args: unknown): number {
    const seq = ++this.lastSequence;
    this.process.stdin?.write(
      `${JSON.stringify({ seq, type: "request", command, arguments: args })}\n`,
    );
    return seq;
  }

  /** Skips the headers between messages. */
  private receive(line: string): void {
    if (!line.startsWith("{")) {
      return;
    }
    const message: ts.server.protocol.Response = JSON.parse(line);
    if (message.type === "response") {
      this.pending.get(message.request_seq)?.(message);
      this.pending.delete(message.request_seq);
    }
  }
}
