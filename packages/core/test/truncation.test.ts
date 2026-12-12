import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createCampaign,
  createCharacter,
  createFaction,
  defineStats,
  getCampaignContext,
  getCharacterById,
  getCharacterDetailsByIds,
  getFactionById,
  listEvents,
  recordEvent,
  setWorldSection,
} from "../src/index.js";
import { characters, factionMembers, relationships } from "../src/db/schema.js";
import { startTestDatabase, type TestDatabase } from "./test-db.js";

let testDb: TestDatabase;

beforeAll(async () => {
  testDb = await startTestDatabase();
}, 120_000);

afterAll(async () => {
  await testDb.stop();
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
}, 30_000);

describe("bounded read metadata", () => {
  it("marks a character relationship list that hit its cap", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Truncation Crown" });
    const pc = await createCharacter(testDb.handle.db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
    });
    const rows = await testDb.handle.db
      .insert(characters)
      .values(
        Array.from({ length: 201 }, (_, index) => ({
          campaignId: campaign.id,
          name: `NPC ${String(index).padStart(3, "0")}`,
          role: "npc" as const,
        })),
      )
      .returning({ id: characters.id });
    await testDb.handle.db.insert(relationships).values(
      rows.map((row) => ({
        campaignId: campaign.id,
        fromCharacterId: pc.id,
        toCharacterId: row.id,
        kind: "acquaintance",
        affinity: 0,
        trust: 0,
      })),
    );

    const detail = await getCharacterById(testDb.handle.db, campaign.id, pc.id);
    expect(detail.relationships).toHaveLength(200);
    expect(detail.truncated).toContain("relationships");
  });

  it("marks a campaign context when the PC page hits its cap", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Context Crown" });
    await testDb.handle.db.insert(characters).values(
      Array.from({ length: 21 }, (_, index) => ({
        campaignId: campaign.id,
        name: `PC ${String(index).padStart(3, "0")}`,
        role: "pc" as const,
      })),
    );

    const context = await getCampaignContext(testDb.handle.db, campaign.id, campaign.id);
    expect(context.playerCharacters).toHaveLength(20);
    expect(context.truncated).toContain("playerCharacters");
  });

  it("truncates long context text and marks the fields", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Budget Crown" });
    await createCharacter(testDb.handle.db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
      description: "d".repeat(2_000),
    });
    await setWorldSection(testDb.handle.db, {
      campaign: campaign.id,
      title: "Current situation",
      content: "w".repeat(2_000),
    });
    await recordEvent(testDb.handle.db, {
      campaign: campaign.id,
      title: "A long scene",
      summary: "A scene with a long record.",
      details: "e".repeat(2_000),
    });

    const context = await getCampaignContext(testDb.handle.db, campaign.id, campaign.id);
    expect(context.worldSections[0]?.content.length).toBeLessThan(2_000);
    expect(context.playerCharacters[0]?.description?.length).toBeLessThan(2_000);
    expect(context.recentEvents[0]?.details?.length).toBeLessThan(2_000);
    expect(context.truncated).toEqual(
      expect.arrayContaining(["worldSectionContent", "characterText", "eventDetails"]),
    );
  });

  it("truncates long event details in list pages", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Event Budget Crown" });
    await recordEvent(testDb.handle.db, {
      campaign: campaign.id,
      title: "A long list event",
      summary: "A scene with a long record.",
      details: "e".repeat(10_000),
    });

    const page = await listEvents(testDb.handle.db, { campaignId: campaign.id });
    expect(page.items[0]?.details?.length).toBeLessThan(10_000);
    expect(page.truncated).toContain("eventDetails");
  });

  it("marks a faction member list that hit its cap", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Faction Crown" });
    const faction = await createFaction(testDb.handle.db, {
      campaign: campaign.id,
      name: "Guild",
    });
    const rows = await testDb.handle.db
      .insert(characters)
      .values(
        Array.from({ length: 501 }, (_, index) => ({
          campaignId: campaign.id,
          name: `Member ${String(index).padStart(3, "0")}`,
          role: "npc" as const,
        })),
      )
      .returning({ id: characters.id });
    await testDb.handle.db.insert(factionMembers).values(
      rows.map((row) => ({
        factionId: faction.id,
        characterId: row.id,
        status: "active" as const,
      })),
    );

    const detail = await getFactionById(testDb.handle.db, campaign.id, faction.id);
    expect(detail.members).toHaveLength(500);
    expect(detail.truncated).toContain("members");
  });

  it("does not report truncation when a bulk collection is exactly at its cap", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Exact Crown" });
    const pc = await createCharacter(testDb.handle.db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
    });
    await defineStats(
      testDb.handle.db,
      Array.from({ length: 500 }, (_, index) => ({
        campaign: campaign.id,
        key: `stat_${String(index).padStart(3, "0")}`,
        name: `Stat ${index}`,
        minValue: 0,
        maxValue: 100,
        defaultValue: 0,
      })),
    );

    const truncated: string[] = [];
    const details = await getCharacterDetailsByIds(
      testDb.handle.db,
      campaign.id,
      [pc.id],
      truncated,
    );
    expect(details[0]?.stats).toHaveLength(500);
    expect(truncated).not.toContain("stats");
  });
});
