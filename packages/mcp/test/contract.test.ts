import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import { createLogger, LocalMediaStore, type AppConfig } from "@roleplay/core";
import { createRoleplayServer } from "../src/server.js";
import { startTestDatabase, type TestDatabase } from "../../core/test/test-db.js";

let testDb: TestDatabase;
let mediaDir: string;

beforeAll(async () => {
  testDb = await startTestDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-mcp-contract-"));
}, 120_000);

afterAll(async () => {
  await testDb.stop();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
}, 30_000);

async function connect() {
  const config: AppConfig = {
    databaseUrl: testDb.connectionString,
    mediaDir,
    importDir: mediaDir,
    webHost: "127.0.0.1",
    webPort: 4317,
    logLevel: "silent",
  };
  const server = createRoleplayServer({
    db: testDb.handle.db,
    config,
    logger: createLogger("silent", 2),
    mediaStore: new LocalMediaStore(mediaDir),
  });
  const client = new Client({ name: "contract-test", version: "0.0.1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, server };
}

async function documentedNames(): Promise<{ tools: string[]; prompts: string[] }> {
  const markdown = await readFile(new URL("../../../docs/mcp-tools.md", import.meta.url), "utf8");
  const promptsHeading = markdown.indexOf("## Prompts");
  expect(promptsHeading).toBeGreaterThan(0);
  const responseHeading = markdown.indexOf("## Response conventions", promptsHeading);
  const rowPattern = /^\|\s*`([a-z0-9_]+)`\s*\|/gm;
  const names = (text: string) =>
    [...text.matchAll(rowPattern)].map((match) => match[1]).filter((name) => name !== undefined);
  return {
    tools: names(markdown.slice(0, promptsHeading)),
    prompts: names(markdown.slice(promptsHeading, responseHeading)),
  };
}

describe("MCP published surface contract", () => {
  it("documents exactly the tools and prompts the server registers", async () => {
    const { client, server } = await connect();
    try {
      const [tools, prompts, docs] = await Promise.all([
        client.listTools(),
        client.listPrompts(),
        documentedNames(),
      ]);
      const actualTools = tools.tools.map((tool) => tool.name).sort();
      const actualPrompts = prompts.prompts.map((prompt) => prompt.name).sort();
      expect(actualTools).toEqual([...docs.tools].sort());
      expect(actualPrompts).toEqual([...docs.prompts].sort());
      expect(new Set(actualTools).size).toBe(actualTools.length);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("gives every tool a usable description, object input schema and non-empty output schema", async () => {
    const { client, server } = await connect();
    try {
      const { tools } = await client.listTools();
      const failures: string[] = [];
      for (const tool of tools) {
        if (!tool.description || tool.description.trim().length < 10) {
          failures.push(`${tool.name}: missing description`);
        }
        if (
          tool.inputSchema.type !== "object" ||
          typeof tool.inputSchema.properties !== "object" ||
          tool.inputSchema.properties === null
        ) {
          failures.push(`${tool.name}: input schema is not an object schema`);
        }
        const output = tool.outputSchema;
        if (
          !output ||
          output.type !== "object" ||
          typeof output.properties !== "object" ||
          output.properties === null ||
          Object.keys(output.properties).length === 0
        ) {
          failures.push(`${tool.name}: output schema has no discoverable fields`);
        }
      }
      expect(failures).toEqual([]);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("publishes all four explicit boolean hints matching each tool's behavior", async () => {
    const { client, server } = await connect();
    const readOnlyTools = new Set([
      "campaign_context",
      "campaign_list",
      "character_get",
      "character_list",
      "event_list",
      "faction_get",
      "faction_list",
      "inventory_list",
      "item_list",
      "relationship_list",
      "skill_list",
      "world_get",
    ]);
    const destructiveTools = new Set(["image_remove", "inventory_remove"]);
    const nonIdempotentTools = new Set([
      "campaign_create",
      "character_create",
      "event_record",
      "faction_create",
      "image_attach",
      "inventory_add",
      "inventory_remove",
      "item_create",
      "skill_adjust",
      "skill_create",
      "stats_adjust",
    ]);
    const openWorldTools = new Set(["image_attach"]);
    try {
      const { tools } = await client.listTools();
      const failures: string[] = [];
      for (const tool of tools) {
        const annotations = tool.annotations;
        if (!annotations) {
          failures.push(`${tool.name}: missing annotations`);
          continue;
        }
        for (const key of [
          "readOnlyHint",
          "destructiveHint",
          "idempotentHint",
          "openWorldHint",
        ] as const) {
          if (typeof annotations[key] !== "boolean") {
            failures.push(`${tool.name}: missing boolean ${key}`);
          }
        }
        if (annotations.readOnlyHint !== readOnlyTools.has(tool.name)) {
          failures.push(`${tool.name}: readOnlyHint should be ${readOnlyTools.has(tool.name)}`);
        }
        if (annotations.destructiveHint !== destructiveTools.has(tool.name)) {
          failures.push(
            `${tool.name}: destructiveHint should be ${destructiveTools.has(tool.name)}`,
          );
        }
        if (annotations.idempotentHint !== !nonIdempotentTools.has(tool.name)) {
          failures.push(
            `${tool.name}: idempotentHint should be ${!nonIdempotentTools.has(tool.name)}`,
          );
        }
        if (annotations.openWorldHint !== openWorldTools.has(tool.name)) {
          failures.push(`${tool.name}: openWorldHint should be ${openWorldTools.has(tool.name)}`);
        }
      }
      expect(failures).toEqual([]);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("fails fast when a registered tool has no output contract", async () => {
    const { client, server } = await connect();
    try {
      expect(() =>
        server.registerTool(
          "missing_output_contract",
          { description: "A tool without an output schema.", inputSchema: z.object({}) },
          () => ({ content: [{ type: "text", text: "unused" }] }),
        ),
      ).toThrow(/Missing output schema/);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("returns structured content that validates against the advertised output schema", async () => {
    const { client, server } = await connect();
    try {
      const { tools } = await client.listTools();
      const create = tools.find((tool) => tool.name === "campaign_create");
      expect(create?.outputSchema).toBeDefined();
      const result = await client.callTool({
        name: "campaign_create",
        arguments: { name: "Contract Crown", premise: "A published output contract." },
      });
      expect(result.isError).not.toBe(true);
      const schema = z.fromJSONSchema(
        create!.outputSchema as Parameters<typeof z.fromJSONSchema>[0],
      );
      const parsed = schema.safeParse(result.structuredContent);
      expect(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues)).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("renders every prompt with required arguments and omits absent optional sections", async () => {
    const { client, server } = await connect();
    const promptText = async (name: string, args: Record<string, string>) => {
      const result = await client.getPrompt({ name, arguments: args });
      return result.messages
        .map((message) => (message.content.type === "text" ? message.content.text : ""))
        .join("\n");
    };
    try {
      const plainCampaign = await promptText("new_campaign", {});
      const premisedCampaign = await promptText("new_campaign", {
        premise: "A drowned kingdom.",
      });
      expect(plainCampaign).not.toContain("Starting idea:");
      expect(premisedCampaign).toContain("Starting idea: A drowned kingdom.");

      const generalStart = await promptText("start_session", {});
      const scopedStart = await promptText("start_session", { campaign: "Crown" });
      expect(generalStart).toContain("Start or resume the roleplay session.");
      expect(scopedStart).toContain('for campaign "Crown"');

      const generalEnd = await promptText("end_session", {});
      const scopedEnd = await promptText("end_session", { campaign: "Crown" });
      expect(generalEnd).toContain("Wrap up this roleplay session.");
      expect(scopedEnd).toContain('for campaign "Crown"');

      const unnamedImport = await promptText("import_from_transcript", {
        transcriptPath: "/imports/chat.txt",
      });
      const namedImport = await promptText("import_from_transcript", {
        transcriptPath: "/imports/chat.txt",
        campaignName: "Imported Crown",
      });
      expect(unnamedImport).toContain("/imports/chat.txt");
      expect(unnamedImport).not.toContain("The new campaign should be named");
      expect(namedImport).toContain('The new campaign should be named "Imported Crown".');

      await expect(
        client.getPrompt({ name: "import_from_transcript", arguments: {} }),
      ).rejects.toThrow();
      expect((await client.listPrompts()).prompts).toHaveLength(4);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("keeps the server usable after rejecting invalid tool input", async () => {
    const { client, server } = await connect();
    try {
      const failed = await client.callTool({
        name: "character_get",
        arguments: { campaign: "missing" },
      });
      expect(failed.isError).toBe(true);
      const content: unknown = failed.content;
      const items = Array.isArray(content) ? (content as { type?: unknown; text?: unknown }[]) : [];
      const text = items
        .filter((item) => item.type === "text" && typeof item.text === "string")
        .map((item) => String(item.text))
        .join("\n");
      expect(text.length).toBeGreaterThan(0);
      expect(text).not.toMatch(/ZodError|TypeError|\bat .+\.ts:\d+/);

      const tools = await client.listTools();
      expect(tools.tools.length).toBeGreaterThan(0);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
