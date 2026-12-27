/** Newest first; a client asking for another version is offered the first. */
const PROTOCOL_VERSIONS = [
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const;

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

export interface McpTool {
  readonly name: string;
  readonly description: string;
  /** JSON Schema of the arguments. */
  readonly inputSchema: Readonly<Record<string, unknown>>;
  run(args: Readonly<Record<string, unknown>>): Promise<string>;
}

type RequestId = string | number;

export type McpResponse = {
  readonly jsonrpc: "2.0";
  readonly id: RequestId | null;
} & (
  | { readonly result: unknown }
  | { readonly error: { readonly code: number; readonly message: string } }
);

/** Answers Model Context Protocol messages, whatever carries them. */
export class McpServer {
  constructor(
    private readonly version: string,
    private readonly tools: ReadonlyArray<McpTool>,
  ) {}

  /** The reply to one JSON-RPC message, or nothing for a notification. */
  async handle(text: string): Promise<McpResponse | undefined> {
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      return fail(null, PARSE_ERROR, "Invalid JSON");
    }
    if (!isRecord(message) || typeof message.method !== "string") {
      return fail(null, INVALID_REQUEST, "Expected a JSON-RPC request");
    }
    const { id, method } = message;
    if (typeof id !== "string" && typeof id !== "number") return undefined;
    const params = isRecord(message.params) ? message.params : {};

    switch (method) {
      case "initialize":
        return succeed(id, {
          protocolVersion:
            PROTOCOL_VERSIONS.find(
              (version) => version === params.protocolVersion,
            ) ?? PROTOCOL_VERSIONS[0],
          capabilities: { tools: {} },
          serverInfo: { name: "fuchsia", version: this.version },
        });
      case "ping":
        return succeed(id, {});
      case "tools/list":
        return succeed(id, {
          tools: this.tools.map(({ name, description, inputSchema }) => ({
            name,
            description,
            inputSchema,
          })),
        });
      case "tools/call":
        return this.callTool(id, params);
      default:
        return fail(id, METHOD_NOT_FOUND, `Unknown method: ${method}`);
    }
  }

  private async callTool(
    id: RequestId,
    params: Readonly<Record<string, unknown>>,
  ): Promise<McpResponse> {
    const tool = this.tools.find(({ name }) => name === params.name);
    if (!tool) {
      return fail(id, INVALID_PARAMS, `Unknown tool: ${String(params.name)}`);
    }
    try {
      const text = await tool.run(
        isRecord(params.arguments) ? params.arguments : {},
      );
      return succeed(id, { content: [{ type: "text", text }] });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      return succeed(id, { content: [{ type: "text", text }], isError: true });
    }
  }
}

function succeed(id: RequestId, result: unknown): McpResponse {
  return { jsonrpc: "2.0", id, result };
}

function fail(
  id: RequestId | null,
  code: number,
  message: string,
): McpResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
