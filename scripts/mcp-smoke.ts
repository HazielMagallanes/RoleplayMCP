import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const transport = new StdioClientTransport({
  command: "node",
  args: [resolve(root, "packages/mcp/dist/index.js")],
  cwd: root,
  env: {
    ...process.env,
    DATABASE_URL:
      process.env.DATABASE_URL ?? "postgresql://roleplay:roleplay@127.0.0.1:55432/roleplay",
    ROLEPLAY_MEDIA_DIR: resolve(root, "data/media"),
    ROLEPLAY_IMPORT_DIR: resolve(root, "data/imports"),
    LOG_LEVEL: "error",
  } as Record<string, string>,
  stderr: "inherit",
});

const client = new Client({ name: "roleplay-smoke", version: "0.0.1" });
await client.connect(transport);

const tools = await client.listTools();
console.log(`tools: ${tools.tools.length}`);
console.log(tools.tools.map((tool) => tool.name).join(", "));

const context = await client.callTool({
  name: "campaign_context",
  arguments: { campaign: "the-ashen-crown", recentEvents: 5 },
});
console.log("context isError:", Boolean(context.isError));
if (context.structuredContent) {
  const data = context.structuredContent as {
    campaign?: { name?: string };
    playerCharacters?: { name: string }[];
    keyNpcs?: { name: string }[];
    recentEvents?: { title: string }[];
  };
  console.log(
    JSON.stringify({
      campaign: data.campaign?.name,
      pcs: data.playerCharacters?.map((character) => character.name),
      npcs: data.keyNpcs?.map((character) => character.name),
      events: data.recentEvents?.map((event) => event.title),
    }),
  );
}

const prompts = await client.listPrompts();
console.log(`prompts: ${prompts.prompts.map((prompt) => prompt.name).join(", ")}`);

await client.close();
