import { describe, expect, it } from "vitest";
import { McpServer } from "./mcp-server";

describe("McpServer", () => {
  it.each([
    ["2024-11-05", "2024-11-05"],
    ["1999-01-01", "2025-06-18"],
  ])("answers protocol version %s with %s", async (requested, offered) => {
    const response = await createServer().handle(
      `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"${requested}"}}`,
    );

    expect(response).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: offered,
        capabilities: { tools: {} },
        serverInfo: { name: "fuchsia", version: "1.2.3" },
      },
    });
  });

  it("does not answer a notification", async () => {
    const response = await createServer().handle(
      '{"jsonrpc":"2.0","method":"notifications/initialized"}',
    );

    expect(response).toBeUndefined();
  });

  it("answers a ping", async () => {
    const response = await createServer().handle(
      '{"jsonrpc":"2.0","id":"a","method":"ping"}',
    );

    expect(response).toEqual({ jsonrpc: "2.0", id: "a", result: {} });
  });

  it("passes the arguments to the tool and returns its text", async () => {
    const response = await createServer().handle(
      '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"greet","arguments":{"name":"Ada"}}}',
    );

    expect(response).toMatchObject({
      result: { content: [{ type: "text", text: "Hello Ada" }] },
    });
  });

  it("returns what a tool throws as a tool error, so the agent can read it", async () => {
    const response = await createServer().handle(
      '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"greet"}}',
    );

    expect(response).toMatchObject({
      result: {
        content: [{ type: "text", text: "Whom?" }],
        isError: true,
      },
    });
  });

  it.each([
    ["{", -32700],
    ["[]", -32600],
    ['{"jsonrpc":"2.0","id":1,"method":"resources/list"}', -32601],
    [
      '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"x"}}',
      -32602,
    ],
  ])("answers %s with error %i", async (message, code) => {
    const response = await createServer().handle(message);

    expect(response).toMatchObject({ error: { code } });
  });

  function createServer(): McpServer {
    return new McpServer("1.2.3", [
      {
        name: "greet",
        description: "Greets",
        inputSchema: { type: "object" },
        async run({ name }) {
          if (typeof name !== "string") {
            throw new Error("Whom?");
          }
          return `Hello ${name}`;
        },
      },
    ]);
  }
});
