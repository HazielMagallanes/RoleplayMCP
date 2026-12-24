import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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

beforeAll(async () => {
  testDb = await startTestDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-mcp-tools-"));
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
  const client = new Client({ name: "workflow-test", version: "0.0.1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, server };
}

async function call(
  client: InstanceType<typeof Client>,
  name: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError, `${name}: ${JSON.stringify(result.content)}`).not.toBe(true);
  const schema = toolOutputSchemas[name];
  expect(schema, `missing schema for ${name}`).toBeDefined();
  const parsed = schema!.safeParse(result.structuredContent);
  expect(parsed.success, `${name}: ${parsed.success ? "" : parsed.error.message}`).toBe(true);
  return result.structuredContent as Record<string, unknown>;
}

async function seedCampaign(client: InstanceType<typeof Client>, name = "Workflow Crown") {
  const campaign = await call(client, "campaign_create", {
    name,
    worldYear: 1,
    worldDateLabel: "First Dawn",
  });
  const slug = campaign.slug as string;
  await call(client, "character_create", { campaign: slug, name: "Kael", role: "pc" });
  await call(client, "character_create", { campaign: slug, name: "Mira", role: "npc" });
  return slug;
}

describe("MCP campaign, character, relationship and event tools", () => {
  it("updates campaign metadata, theme and time and lists the campaign", async () => {
    const { client, server } = await connect();
    try {
      const slug = await seedCampaign(client);
      const updated = await call(client, "campaign_update", {
        campaign: slug,
        premise: "An updated premise.",
        storySoFar: "A compact recap.",
        worldYear: 2,
      });
      expect(updated.premise).toBe("An updated premise.");
      expect(updated.storySoFar).toBe("A compact recap.");

      const themed = await call(client, "campaign_set_theme", {
        campaign: slug,
        theme: { preset: "ember" },
      });
      expect((themed.theme as { preset: string }).preset).toBe("ember");

      const timed = await call(client, "world_time_set", {
        campaign: slug,
        worldYear: 3,
        worldDateLabel: "Long Night",
        worldTimeOfDay: "night",
      });
      expect(timed.worldYear).toBe(3);
      expect(timed.worldTimeOfDay).toBe("night");

      const listed = await call(client, "campaign_list", {});
      expect((listed.campaigns as { slug: string }[]).map((item) => item.slug)).toContain(slug);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("reads, updates and filters characters and manages relationships", async () => {
    const { client, server } = await connect();
    try {
      const slug = await seedCampaign(client);
      const npcList = await call(client, "character_list", {
        campaign: slug,
        role: "npc",
      });
      expect((npcList.items as { name: string }[]).map((item) => item.name)).toEqual(["Mira"]);

      const fetched = await call(client, "character_get", { campaign: slug, character: "Mira" });
      expect((fetched.character as { name: string }).name).toBe("Mira");
      expect((fetched.imageAction as { status: string }).status).toBe("missing");

      const updated = await call(client, "character_update", {
        campaign: slug,
        character: "Mira",
        summary: "An updated summary.",
        importance: 5,
      });
      expect((updated.character as { summary: string }).summary).toBe("An updated summary.");

      const relationship = await call(client, "relationship_set", {
        campaign: slug,
        from: "Kael",
        to: "Mira",
        kind: "ally",
        affinity: 20,
        trust: 30,
      });
      expect(relationship.affinity).toBe(20);

      const edges = await call(client, "relationship_list", {
        campaign: slug,
        character: "Kael",
        direction: "from",
      });
      expect((edges.relationships as unknown[]).length).toBe(1);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("records, filters and corrects curated events", async () => {
    const { client, server } = await connect();
    try {
      const slug = await seedCampaign(client);
      const event = await call(client, "event_record", {
        campaign: slug,
        title: "A favor at the docks",
        summary: "Kael bails Mira out of a customs hold.",
        participants: ["Kael", "Mira"],
        location: "East Docks",
      });
      const eventId = event.id as string;

      const corrected = await call(client, "event_update", {
        campaign: slug,
        event: eventId,
        title: "A favor at the East Docks",
        importance: 4,
        tags: ["favor"],
      });
      expect(corrected.title).toBe("A favor at the East Docks");
      expect(corrected.importance).toBe(4);

      const listed = await call(client, "event_list", {
        campaign: slug,
        character: "Mira",
        q: "favor",
      });
      const items = listed.items as { id: string; title: string }[];
      expect(items).toHaveLength(1);
      expect(items[0]?.title).toBe("A favor at the East Docks");
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe("MCP image tools", () => {
  it("attaches a local import image to an NPC and removes it", async () => {
    const { client, server } = await connect();
    try {
      const slug = await seedCampaign(client);
      await writeFile(
        join(mediaDir, "npc-portrait.png"),
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFklEQVQYlWMQkdP4TwxmGFUoQtfgAQBnLYbFEKfWTwAAAABJRU5ErkJggg==",
          "base64",
        ),
      );
      const attached = await call(client, "image_attach", {
        campaign: slug,
        entityType: "character",
        entity: "Mira",
        imagePath: join(mediaDir, "npc-portrait.png"),
        credit: "Local fixture",
      });
      expect((attached.image as { id: string }).id).toBeTruthy();
      const loaded = await call(client, "character_get", { campaign: slug, character: "Mira" });
      expect((loaded.imageAction as { status: string }).status).toBe("assigned");

      const removed = await call(client, "image_remove", {
        campaign: slug,
        entityType: "character",
        entity: "Mira",
      });
      expect(removed).toEqual({ ok: true });
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe("MCP optional argument branches", () => {
  it("covers filters, cursors, page markers and optional campaign context flags", async () => {
    const { client, server } = await connect();
    try {
      const slug = await seedCampaign(client);
      await call(client, "skill_create", { campaign: slug, name: "Shadowstep" });
      await call(client, "skill_create", { campaign: slug, name: "Arcana" });
      const skillsFirst = await call(client, "skill_list", { campaign: slug, limit: 1 });
      expect(skillsFirst.nextCursor).toBeTruthy();
      await call(client, "skill_list", {
        campaign: slug,
        limit: 1,
        cursor: skillsFirst.nextCursor as string,
      });

      await call(client, "item_create", {
        campaign: slug,
        name: "Lantern",
        type: "tool",
        rarity: "rare",
      });
      await call(client, "item_create", {
        campaign: slug,
        name: "Rope",
        type: "tool",
        rarity: "rare",
      });
      const itemsFirst = await call(client, "item_list", {
        campaign: slug,
        q: "r",
        type: "tool",
        rarity: "rare",
        limit: 1,
      });
      expect(itemsFirst.nextCursor).toBeTruthy();
      await call(client, "item_list", {
        campaign: slug,
        limit: 1,
        cursor: itemsFirst.nextCursor as string,
      });

      await call(client, "faction_create", { campaign: slug, name: "Harbor Guild" });
      await call(client, "event_record", {
        campaign: slug,
        title: "Event one",
        summary: "First scene.",
        participants: ["Kael"],
        factions: ["Harbor Guild"],
        kind: "scene",
      });
      await call(client, "event_record", {
        campaign: slug,
        title: "Event two",
        summary: "Second scene.",
        participants: ["Kael"],
        factions: ["Harbor Guild"],
        kind: "scene",
      });
      const eventsFirst = await call(client, "event_list", {
        campaign: slug,
        character: "Kael",
        faction: "Harbor Guild",
        kind: "scene",
        q: "event",
        includeTurns: true,
        limit: 1,
      });
      expect(eventsFirst.nextCursor).toBeTruthy();
      await call(client, "event_list", {
        campaign: slug,
        cursor: eventsFirst.nextCursor as string,
      });

      const characters = await call(client, "character_list", { campaign: slug, limit: 1 });
      expect(characters.nextCursor).toBeTruthy();

      const minimalContext = await call(client, "campaign_context", {
        campaign: slug,
        recentEvents: 0,
        includeFactions: false,
        includePcs: false,
        includeKeyNpcs: false,
      });
      expect(minimalContext).toMatchObject({
        playerCharacters: [],
        keyNpcs: [],
        factions: [],
        recentEvents: [],
      });
      await call(client, "campaign_context", {
        campaign: slug,
        recentEvents: 2,
        includeFactions: true,
        includePcs: true,
        includeKeyNpcs: true,
      });

      const noCampaignEvents = await call(client, "event_list", {});
      expect(noCampaignEvents.items).toBeDefined();
      await call(client, "faction_list", {});
      await call(client, "relationship_list", {});
      await call(client, "stats_define", {
        definitions: [{ key: "mana", name: "Mana", minValue: 0, maxValue: 10, defaultValue: 5 }],
      });
      await call(client, "faction_create", { campaign: slug, name: "Harbor Court" });
      const factionsPage = await call(client, "faction_list", {
        campaign: slug,
        q: "harbor",
        status: "active",
        limit: 1,
      });
      expect(factionsPage.nextCursor).toBeTruthy();
      await call(client, "faction_list", {
        campaign: slug,
        limit: 1,
        cursor: factionsPage.nextCursor as string,
      });
      const noRankMember = await call(client, "faction_member_set", {
        campaign: slug,
        faction: "Harbor Guild",
        character: "Mira",
      });
      expect(noRankMember.rank).toBeNull();
      const ranked = await call(client, "skill_assign", {
        campaign: slug,
        character: "Kael",
        skill: "Shadowstep",
        mastery: 20,
      });
      expect(ranked.mastery).toBe(20);
      await call(client, "item_list", {});
      await call(client, "relationship_set", {
        campaign: slug,
        from: "Kael",
        to: "Mira",
        kind: "ally",
      });
      await call(client, "relationship_set", {
        campaign: slug,
        from: "Mira",
        to: "Kael",
        kind: "rival",
      });
      const relationshipsFirst = await call(client, "relationship_list", {
        campaign: slug,
        limit: 1,
      });
      expect(relationshipsFirst.nextCursor).toBeTruthy();
      await call(client, "relationship_list", {
        campaign: slug,
        limit: 1,
        cursor: relationshipsFirst.nextCursor as string,
      });

      const themed = await call(client, "campaign_set_theme", {
        theme: { preset: "slate" },
      });
      expect((themed.theme as { preset: string }).preset).toBe("slate");
      await call(client, "world_time_set", { campaign: slug, worldDateLabel: "High Noon" });
      await call(client, "world_time_set", { campaign: slug, worldYear: 20 });

      const sparse = await call(client, "campaign_create", { name: "Sparse Crown" });
      const sparseSlug = sparse.slug as string;
      await call(client, "campaign_context", { campaign: sparseSlug });
      const sparseTime = await call(client, "world_time_set", {
        campaign: sparseSlug,
        worldTimeOfDay: "dusk",
      });
      expect(sparseTime.worldTimeOfDay).toBe("dusk");
      const other = await call(client, "campaign_create", { name: "Other Crown" });
      const otherSlug = other.slug as string;
      await call(client, "world_time_set", { campaign: otherSlug, worldDateLabel: "Noon" });

      await call(client, "event_record", {
        campaign: slug,
        title: "Long context event",
        summary: "Long details.",
        details: "D".repeat(1_500),
      });
      const contextWithTruncation = await call(client, "campaign_context", {
        campaign: slug,
        includePcs: false,
        includeKeyNpcs: false,
        includeFactions: false,
      });
      expect(contextWithTruncation.truncated).toContain("eventDetails");
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("covers turn dedupe, multi-change output and session metadata", async () => {
    const { client, server } = await connect();
    try {
      const slug = await seedCampaign(client);
      await call(client, "item_create", { campaign: slug, name: "Torch" });
      const input = {
        campaign: slug,
        clientTurnId: "mcp-duplicate-turn",
        summary: "A two-change turn.",
        participants: ["Kael"],
        changes: [
          { op: "inventory" as const, character: "Kael", item: "Torch", quantityDelta: 1 },
          { op: "inventory" as const, character: "Kael", item: "Torch", quantityDelta: 1 },
        ],
      };
      const first = await client.callTool({ name: "turn_commit", arguments: input });
      expect(first.isError).not.toBe(true);
      const second = await client.callTool({ name: "turn_commit", arguments: input });
      expect(second.isError).not.toBe(true);
      expect((second.structuredContent as { deduplicated?: boolean }).deduplicated).toBe(true);
      const third = await client.callTool({
        name: "turn_commit",
        arguments: {
          campaign: slug,
          clientTurnId: "mcp-single-session-turn",
          summary: "A single-change turn.",
          participants: ["Kael"],
          changes: [
            { op: "inventory" as const, character: "Kael", item: "Torch", quantityDelta: 1 },
          ],
        },
        _meta: { "ai.opencode/sessionID": "session-123" },
      });
      expect(third.isError).not.toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("marks truncated campaign and world listings with metadata", async () => {
    const { client, server } = await connect();
    try {
      const slug = await seedCampaign(client);
      const [campaign] = await testDb.handle.sql<{ id: string }[]>`
        select id from campaigns where slug = ${slug}
      `;
      if (!campaign) throw new Error("campaign fixture missing");
      await testDb.handle.sql.unsafe(`
        insert into campaigns (id, name, slug, theme)
        select gen_random_uuid(), 'Bulk ' || g, 'bulk-' || g, '{}'::jsonb
        from generate_series(1, 201) g
      `);
      await testDb.handle.sql.unsafe(`
        insert into world_sections (id, campaign_id, key, title, content, sort_order)
        select gen_random_uuid(), '${campaign.id}', 'section-' || g, 'Section ' || g, 'Content', g
        from generate_series(1, 201) g
      `);
      const campaigns = await call(client, "campaign_list", {});
      expect(campaigns.truncated).toContain("campaigns");
      const world = await call(client, "world_get", { campaign: slug });
      expect(world.truncated).toContain("worldSections");

      await testDb.handle.sql.unsafe(`
        insert into items (id, campaign_id, name)
        select gen_random_uuid(), '${campaign.id}', 'Bulk item ' || g
        from generate_series(1, 501) g
      `);
      const [kael] = await testDb.handle.sql<{ id: string }[]>`
        select id from characters where campaign_id = ${campaign.id} and name = 'Kael'
      `;
      if (!kael) throw new Error("character fixture missing");
      await testDb.handle.sql.unsafe(`
        insert into inventory (id, character_id, item_id)
        select gen_random_uuid(), '${kael.id}', id from items
        where campaign_id = '${campaign.id}' and name like 'Bulk item %'
      `);
      const inventory = await call(client, "inventory_list", {
        campaign: slug,
        character: "Kael",
      });
      expect(inventory.truncated).toContain("inventory");

      await call(client, "skill_create", { campaign: slug, name: "Rankless" });
      const assigned = await call(client, "skill_assign", {
        campaign: slug,
        character: "Kael",
        skill: "Rankless",
        mastery: 10,
        rank: null,
      });
      expect(assigned.rank).toBeTruthy();
      const adjusted = await call(client, "skill_adjust", {
        campaign: slug,
        character: "Kael",
        skill: "Rankless",
        delta: 5,
        rank: null,
      });
      expect(adjusted.rank).toBeTruthy();
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe("MCP catalog, inventory and faction tools", () => {
  it("updates skills and items, adds/removes inventory and lists the results", async () => {
    const { client, server } = await connect();
    try {
      const slug = await seedCampaign(client);
      await call(client, "skill_create", { campaign: slug, name: "Shadowstep" });
      const skill = await call(client, "skill_update", {
        campaign: slug,
        skill: "Shadowstep",
        category: "Stealth",
        description: "Move unseen.",
      });
      expect(skill.category).toBe("Stealth");
      const skills = await call(client, "skill_list", { campaign: slug });
      expect((skills.skills as { name: string }[]).map((item) => item.name)).toEqual([
        "Shadowstep",
      ]);

      await call(client, "item_create", { campaign: slug, name: "Lantern" });
      const item = await call(client, "item_update", {
        campaign: slug,
        item: "Lantern",
        description: "Burns cold.",
        rarity: "rare",
      });
      expect(item.rarity).toBe("rare");

      await call(client, "inventory_add", {
        campaign: slug,
        character: "Kael",
        item: "Lantern",
        quantity: 3,
        equipped: true,
      });
      const afterAdd = await call(client, "inventory_list", {
        campaign: slug,
        character: "Kael",
      });
      const entries = afterAdd.inventory as { name: string; quantity: number; equipped: boolean }[];
      expect(entries).toMatchObject([{ name: "Lantern", quantity: 3, equipped: true }]);

      await call(client, "inventory_remove", {
        campaign: slug,
        character: "Kael",
        item: "Lantern",
        quantity: 1,
      });
      const afterPartial = await call(client, "inventory_list", {
        campaign: slug,
        character: "Kael",
      });
      expect((afterPartial.inventory as { quantity: number }[])[0]?.quantity).toBe(2);

      await call(client, "inventory_remove", {
        campaign: slug,
        character: "Kael",
        item: "Lantern",
      });
      const afterRemoval = await call(client, "inventory_list", {
        campaign: slug,
        character: "Kael",
      });
      expect(afterRemoval.inventory).toEqual([]);

      const items = await call(client, "item_list", {
        campaign: slug,
        q: "lant",
        rarity: "rare",
      });
      expect((items.items as { name: string }[]).map((entry) => entry.name)).toEqual(["Lantern"]);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("updates factions and sets membership, relations and reputation", async () => {
    const { client, server } = await connect();
    try {
      const slug = await seedCampaign(client);
      await call(client, "faction_create", { campaign: slug, name: "Harbor Guild" });
      await call(client, "faction_create", { campaign: slug, name: "Salt Court" });
      const faction = await call(client, "faction_update", {
        campaign: slug,
        faction: "Harbor Guild",
        ideology: "The sea decides who keeps what it returns.",
        influence: 70,
      });
      expect(faction.influence).toBe(70);

      const member = await call(client, "faction_member_set", {
        campaign: slug,
        faction: "Harbor Guild",
        character: "Mira",
        rank: "captain",
      });
      expect(member.rank).toBe("captain");

      const relation = await call(client, "faction_relation_set", {
        campaign: slug,
        from: "Harbor Guild",
        to: "Salt Court",
        kind: "rival",
        affinity: -40,
      });
      expect(relation.affinity).toBe(-40);

      const reputation = await call(client, "faction_reputation_set", {
        campaign: slug,
        faction: "Harbor Guild",
        character: "Kael",
        standing: 15,
        title: "Trusted outsider",
      });
      expect(reputation.standing).toBe(15);

      const sheet = await call(client, "faction_get", {
        campaign: slug,
        faction: "Harbor Guild",
      });
      const detail = sheet.faction as {
        members: unknown[];
        relations: unknown[];
        reputations: unknown[];
      };
      expect(detail.members).toHaveLength(1);
      expect(detail.relations).toHaveLength(1);
      expect(detail.reputations).toHaveLength(1);

      const list = await call(client, "faction_list", {
        campaign: slug,
        q: "harbor",
        status: "active",
      });
      expect((list.factions as { name: string }[]).map((entry) => entry.name)).toEqual([
        "Harbor Guild",
      ]);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
