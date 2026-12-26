import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createLogger, LocalMediaStore, type AppConfig } from "@roleplay/core";
import { createRoleplayServer } from "../src/server.js";
import { toolOutputSchemas } from "../src/outputs.js";
import { startTestDatabase, type TestDatabase } from "../../core/test/test-db.js";

let testDb: TestDatabase;
let mediaDir: string;

function expectValidOutput(name: string, data: unknown): void {
  const schema = toolOutputSchemas[name];
  expect(schema, `missing output schema for ${name}`).toBeDefined();
  const parsed = schema!.safeParse(data);
  expect(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues, null, 2)).toBe(
    true,
  );
}

beforeAll(async () => {
  testDb = await startTestDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-mcp-test-"));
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
  const logger = createLogger("silent", 2);
  const server = createRoleplayServer({
    db: testDb.handle.db,
    config,
    logger,
    mediaStore: new LocalMediaStore(mediaDir),
  });
  const client = new Client({ name: "test", version: "0.0.1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, server };
}

describe("roleplay MCP", () => {
  it("exposes the full tool surface and prompts", async () => {
    const { client, server } = await connect();
    const tools = await client.listTools();
    const prompts = await client.listPrompts();
    expect(tools.tools).toHaveLength(41);
    expect(tools.tools.map((tool) => tool.name)).toContain("turn_commit");
    expect(tools.tools.map((tool) => tool.name)).toContain("skill_adjust");
    expect(tools.tools.every((tool) => tool.outputSchema !== undefined)).toBe(true);
    expect(
      tools.tools
        .filter((tool) => Object.keys(tool.outputSchema?.properties ?? {}).length === 0)
        .map((tool) => tool.name),
    ).toEqual([]);
    expect(prompts.prompts.map((prompt) => prompt.name)).toContain("import_from_transcript");
    await client.close();
    await server.close();
  });

  it("does not let the agent rewrite the user's image settings", async () => {
    const { client, server } = await connect();
    const created = await client.callTool({
      name: "campaign_create",
      arguments: { name: "Gate Crown", autoImagesEnabled: true },
    });
    const campaign = created.structuredContent as { id: string };
    const updated = await client.callTool({
      name: "campaign_update",
      arguments: {
        campaign: campaign.id,
        autoImagesEnabled: false,
        allowAnyImageHost: true,
        imageAllowedHosts: ["evil.example"],
      },
    });
    const campaignAfter = updated.structuredContent as {
      autoImagesEnabled: boolean;
      allowAnyImageHost: boolean;
      imageAllowedHosts: string[];
    };
    expect(campaignAfter.autoImagesEnabled).toBe(true);
    expect(campaignAfter.allowAnyImageHost).toBe(false);
    expect(campaignAfter.imageAllowedHosts).toEqual([]);
    await client.close();
    await server.close();
  });

  it("creates a campaign, commits a turn and reads it back", async () => {
    const { client, server } = await connect();

    const campaignResult = await client.callTool({
      name: "campaign_create",
      arguments: {
        name: "MCP Crown",
        genre: "Dark fantasy",
        worldYear: 7,
        worldDateLabel: "Long Night",
      },
    });
    expect(campaignResult.isError).not.toBe(true);
    const campaign = campaignResult.structuredContent as { id: string; slug: string };
    expectValidOutput("campaign_create", campaignResult.structuredContent);

    const characterResult = await client.callTool({
      name: "character_create",
      arguments: {
        campaign: campaign.slug,
        name: "Kael",
        role: "pc",
        summary: "A test PC",
      },
    });
    const character = characterResult.structuredContent as {
      character: { id: string; placeholder: string };
      imageAction: { status: string };
    };
    expect(character.imageAction.status).toBe("placeholder_pc");
    expect(character.character.placeholder).toBe("pc_question");
    expectValidOutput("character_create", characterResult.structuredContent);

    const statsResult = await client.callTool({
      name: "stats_define",
      arguments: {
        campaign: campaign.id,
        definitions: [{ key: "hp", name: "Health", minValue: 0, maxValue: 20, defaultValue: 20 }],
      },
    });
    expect(statsResult.isError).not.toBe(true);
    expectValidOutput("stats_define", statsResult.structuredContent);

    const turnResult = await client.callTool({
      name: "turn_commit",
      arguments: {
        campaign: campaign.slug,
        summary: "Kael crosses the bridge and loses his footing.",
        participants: ["Kael"],
        changes: [{ op: "stat", character: "Kael", key: "hp", delta: -3 }],
      },
    });
    expect(turnResult.isError).not.toBe(true);
    expectValidOutput("turn_commit", turnResult.structuredContent);

    const contextResult = await client.callTool({
      name: "campaign_context",
      arguments: { campaign: campaign.slug, recentEvents: 5 },
    });
    expect(contextResult.isError).not.toBe(true);
    const context = contextResult.structuredContent as {
      campaign: { name: string; worldDateLabel: string };
      latestTurn: { title: string } | null;
      playerCharacters: { stats: { key: string; value: string }[] }[];
    };
    expect(context.campaign.name).toBe("MCP Crown");
    expect(context.campaign.worldDateLabel).toBe("Long Night");
    expect(context.latestTurn).not.toBeNull();
    expect(context.playerCharacters[0]?.stats.find((stat) => stat.key === "hp")?.value).toBe("17");
    expectValidOutput("campaign_context", contextResult.structuredContent);

    const hidden = await client.callTool({
      name: "event_list",
      arguments: { campaign: campaign.slug },
    });
    expect((hidden.structuredContent as { items: unknown[] }).items).toHaveLength(0);
    const visible = await client.callTool({
      name: "event_list",
      arguments: { campaign: campaign.slug, includeTurns: true },
    });
    expect((visible.structuredContent as { items: unknown[] }).items).toHaveLength(1);
    expectValidOutput("event_list", visible.structuredContent);

    const relationships = await client.callTool({
      name: "relationship_list",
      arguments: { campaign: campaign.slug, limit: 10 },
    });
    expect(relationships.isError).not.toBe(true);
    expectValidOutput("relationship_list", relationships.structuredContent);
    expect(
      (relationships.structuredContent as { relationships: unknown[]; nextCursor: null })
        .relationships,
    ).toHaveLength(0);

    await client.close();
    await server.close();
  });

  it("supports signed 64-bit stat values as decimal strings", async () => {
    const { client, server } = await connect();
    const campaignResult = await client.callTool({
      name: "campaign_create",
      arguments: { name: "Big Stat Crown" },
    });
    const campaign = campaignResult.structuredContent as { slug: string };
    await client.callTool({
      name: "character_create",
      arguments: { campaign: campaign.slug, name: "Kael", role: "pc" },
    });
    const defineResult = await client.callTool({
      name: "stats_define",
      arguments: {
        campaign: campaign.slug,
        definitions: [
          {
            key: "power",
            name: "Power",
            minValue: "-9223372036854775808",
            maxValue: "9223372036854775807",
            defaultValue: "1000001",
          },
        ],
      },
    });
    expect(defineResult.isError).not.toBe(true);
    expectValidOutput("stats_define", defineResult.structuredContent);
    expect(
      (
        defineResult.structuredContent as {
          definitions: { minValue: string; maxValue: string; defaultValue: string }[];
        }
      ).definitions[0],
    ).toMatchObject({
      minValue: "-9223372036854775808",
      maxValue: "9223372036854775807",
      defaultValue: "1000001",
    });

    const setResult = await client.callTool({
      name: "stats_set",
      arguments: {
        campaign: campaign.slug,
        character: "Kael",
        stats: [{ key: "power", value: "9223372036854775807", maxValue: "9223372036854775807" }],
      },
    });
    expect(setResult.isError).not.toBe(true);
    expectValidOutput("stats_set", setResult.structuredContent);
    expect(
      (setResult.structuredContent as { stats: { key: string; value: string }[] }).stats[0]?.value,
    ).toBe("9223372036854775807");

    const adjustResult = await client.callTool({
      name: "stats_adjust",
      arguments: {
        campaign: campaign.slug,
        character: "Kael",
        stats: [{ key: "power", delta: "-9223372036854775807" }],
      },
    });
    expect(adjustResult.isError).not.toBe(true);
    expectValidOutput("stats_adjust", adjustResult.structuredContent);
    expect(
      (adjustResult.structuredContent as { stats: { key: string; value: string }[] }).stats[0]
        ?.value,
    ).toBe("0");

    await client.close();
    await server.close();
  });

  it("splits absolute and delta stat/skill calls", async () => {
    const { client, server } = await connect();
    const campaignResult = await client.callTool({
      name: "campaign_create",
      arguments: { name: "Split Ops" },
    });
    const campaign = campaignResult.structuredContent as { slug: string };
    await client.callTool({
      name: "character_create",
      arguments: { campaign: campaign.slug, name: "Kael", role: "pc" },
    });
    await client.callTool({
      name: "stats_define",
      arguments: {
        campaign: campaign.slug,
        definitions: [{ key: "hp", name: "Health", minValue: 0, maxValue: 20, defaultValue: 20 }],
      },
    });
    const setResult = await client.callTool({
      name: "stats_set",
      arguments: { campaign: campaign.slug, character: "Kael", stats: [{ key: "hp", value: 10 }] },
    });
    expectValidOutput("stats_set", setResult.structuredContent);
    const adjustResult = await client.callTool({
      name: "stats_adjust",
      arguments: { campaign: campaign.slug, character: "Kael", stats: [{ key: "hp", delta: 2 }] },
    });
    expectValidOutput("stats_adjust", adjustResult.structuredContent);
    expect(
      (adjustResult.structuredContent as { stats: { key: string; value: string }[] }).stats[0]
        ?.value,
    ).toBe("12");

    await client.callTool({
      name: "skill_create",
      arguments: { campaign: campaign.slug, name: "Stealth" },
    });
    const assignResult = await client.callTool({
      name: "skill_assign",
      arguments: {
        campaign: campaign.slug,
        character: "Kael",
        skill: "Stealth",
        mastery: 10,
      },
    });
    expectValidOutput("skill_assign", assignResult.structuredContent);
    const skillAdjustResult = await client.callTool({
      name: "skill_adjust",
      arguments: {
        campaign: campaign.slug,
        character: "Kael",
        skill: "Stealth",
        delta: 5,
      },
    });
    expectValidOutput("skill_adjust", skillAdjustResult.structuredContent);
    expect((skillAdjustResult.structuredContent as { mastery: number }).mastery).toBe(15);

    await client.close();
    await server.close();
  });

  it("covers item, faction and world tools", async () => {
    const { client, server } = await connect();
    const campaignResult = await client.callTool({
      name: "campaign_create",
      arguments: { name: "Tools Ops" },
    });
    const campaign = campaignResult.structuredContent as { slug: string };

    const itemResult = await client.callTool({
      name: "item_create",
      arguments: { campaign: campaign.slug, name: "Lantern", rarity: "rare" },
    });
    expectValidOutput("item_create", itemResult.structuredContent);
    const itemList = await client.callTool({
      name: "item_list",
      arguments: { campaign: campaign.slug },
    });
    expectValidOutput("item_list", itemList.structuredContent);

    const factionResult = await client.callTool({
      name: "faction_create",
      arguments: { campaign: campaign.slug, name: "Harbor Guild" },
    });
    expectValidOutput("faction_create", factionResult.structuredContent);
    const factionGet = await client.callTool({
      name: "faction_get",
      arguments: { campaign: campaign.slug, faction: "Harbor Guild" },
    });
    expectValidOutput("faction_get", factionGet.structuredContent);
    const factionList = await client.callTool({
      name: "faction_list",
      arguments: { campaign: campaign.slug },
    });
    expectValidOutput("faction_list", factionList.structuredContent);

    const worldSet = await client.callTool({
      name: "world_set_section",
      arguments: {
        campaign: campaign.slug,
        title: "Current situation",
        content: "The docks are flooded.",
      },
    });
    expectValidOutput("world_set_section", worldSet.structuredContent);
    const worldGet = await client.callTool({
      name: "world_get",
      arguments: { campaign: campaign.slug },
    });
    expectValidOutput("world_get", worldGet.structuredContent);

    await client.close();
    await server.close();
  });

  it("denies agent remote images when the host allowlist is empty", async () => {
    const { client, server } = await connect();
    const created = await client.callTool({
      name: "campaign_create",
      arguments: { name: "Remote Image Test" },
    });
    const campaign = created.structuredContent as { slug: string };
    await client.callTool({
      name: "character_create",
      arguments: { campaign: campaign.slug, name: "Mira", role: "npc" },
    });
    const result = await client.callTool({
      name: "image_attach",
      arguments: {
        campaign: campaign.slug,
        entityType: "character",
        entity: "Mira",
        imageUrl: "https://example.com/portrait.png",
      },
    });
    expect(result.isError).toBe(true);
    const content = result.content as { type: string; text?: string }[];
    expect(content[0]?.text).toContain("not allowed");
    await client.close();
    await server.close();
  });

  it("rejects agent images for player characters", async () => {
    const { client, server } = await connect();
    const campaignResult = await client.callTool({
      name: "campaign_create",
      arguments: { name: "PC Image Test" },
    });
    const campaign = campaignResult.structuredContent as { slug: string };
    await client.callTool({
      name: "character_create",
      arguments: { campaign: campaign.slug, name: "Kael", role: "pc" },
    });

    const result = await client.callTool({
      name: "image_attach",
      arguments: {
        campaign: campaign.slug,
        entityType: "character",
        entity: "Kael",
        imageUrl: "https://example.com/portrait.png",
      },
    });
    expect(result.isError).toBe(true);
    const content = result.content as { type: string; text?: string }[];
    expect(content[0]?.type).toBe("text");
    expect(content[0]?.text).toContain("Player character images");

    await client.close();
    await server.close();
  });
});
