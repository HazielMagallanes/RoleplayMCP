import { OpenAPIHono } from "@hono/zod-openapi";
import { createLogger, type Database, type LocalMediaStore } from "@roleplay/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerMcpRoutes } from "../src/routes/mcp.js";
import type { AppVariables } from "../src/types.js";

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  handleRequest: vi.fn(),
  transportClose: vi.fn(),
  serverClose: vi.fn(),
}));

vi.mock("@roleplay/mcp", () => ({
  createRoleplayServer: () => ({
    connect: mocks.connect,
    close: mocks.serverClose,
  }),
}));

vi.mock("@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js", () => ({
  WebStandardStreamableHTTPServerTransport: class {
    handleRequest = mocks.handleRequest;
    close = mocks.transportClose;
  },
}));

describe("HTTP MCP route failures", () => {
  beforeEach(() => {
    mocks.connect.mockReset();
    mocks.handleRequest.mockReset();
    mocks.transportClose.mockReset();
    mocks.serverClose.mockReset();
  });

  it("returns a JSON-RPC 500 and swallows cleanup failures when the MCP session fails", async () => {
    const consoleError = vi.fn();
    mocks.connect.mockRejectedValue(new Error("connect failed"));
    mocks.transportClose.mockRejectedValue(new Error("transport close failed"));
    mocks.serverClose.mockRejectedValue(new Error("server close failed"));
    const logger = createLogger("silent", 1);
    logger.error = consoleError;

    const app = new OpenAPIHono<{ Variables: AppVariables }>();
    registerMcpRoutes(app, {
      db: {} as Database,
      config: {
        databaseUrl: "postgres://unused",
        mediaDir: "/tmp",
        importDir: "/tmp",
        webHost: "127.0.0.1",
        webPort: 4317,
        logLevel: "silent",
      },
      mediaStore: {} as LocalMediaStore,
      logger,
    });

    const response = await app.request("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      jsonrpc: "2.0",
      error: { code: -32603, message: "Internal server error" },
      id: null,
    });
    expect(consoleError).toHaveBeenCalledOnce();
    expect(mocks.transportClose).toHaveBeenCalledOnce();
    expect(mocks.serverClose).toHaveBeenCalledOnce();
  });

  it("returns the stateless method-not-allowed JSON-RPC error for GET and DELETE", async () => {
    const app = new OpenAPIHono<{ Variables: AppVariables }>();
    registerMcpRoutes(app, {
      db: {} as Database,
      config: {
        databaseUrl: "postgres://unused",
        mediaDir: "/tmp",
        importDir: "/tmp",
        webHost: "127.0.0.1",
        webPort: 4317,
        logLevel: "silent",
      },
      mediaStore: {} as LocalMediaStore,
      logger: createLogger("silent", 1),
    });
    for (const method of ["GET", "DELETE"] as const) {
      const response = await app.request("/mcp", { method });
      expect(response.status).toBe(405);
      expect(await response.json()).toEqual({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed in stateless mode." },
        id: null,
      });
    }
  });
});
