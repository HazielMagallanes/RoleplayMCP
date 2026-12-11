import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const transport = new StreamableHTTPClientTransport(new URL("http://127.0.0.1:4317/mcp"));
const client = new Client({ name: "roleplay-http-smoke", version: "0.0.1" });
await client.connect(transport);

const tools = await client.listTools();
console.log(`http tools: ${tools.tools.length}`);
const result = await client.callTool({
  name: "campaign_context",
  arguments: { campaign: "the-ashen-crown", recentEvents: 3 },
});
console.log("isError:", Boolean(result.isError));
const data = result.structuredContent as
  { campaign?: { name?: string }; counts?: Record<string, number> } | undefined;
console.log(JSON.stringify({ campaign: data?.campaign?.name, counts: data?.counts }));
await client.close();
