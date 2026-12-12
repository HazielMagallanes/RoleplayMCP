import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createRoleplayServer } from "@roleplay/mcp";
import type { App, WebAppOptions } from "../types.js";

export function registerMcpRoutes(app: App, options: WebAppOptions): void {
  const { db, config, mediaStore, logger } = options;

  // Streamable HTTP MCP, stateless. Stateless transports are single-request;
  // create a fresh server/transport pair per POST as the SDK requires.
  app.post("/mcp", async (c) => {
    const server = createRoleplayServer({ db, config, mediaStore, logger });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      maxRequestBodySize: 8 * 1024 * 1024,
    });
    try {
      await server.connect(transport);
      return await transport.handleRequest(c.req.raw);
    } catch (error) {
      logger.error({ err: error }, "http mcp request failed");
      return c.json(
        {
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        },
        500,
      );
    } finally {
      await transport.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  });
  app.on(["GET", "DELETE"], "/mcp", (c) =>
    c.json(
      {
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed in stateless mode." },
        id: null,
      },
      405,
    ),
  );
}
