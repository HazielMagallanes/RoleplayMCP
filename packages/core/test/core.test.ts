import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { DEFAULT_THEME } from "@roleplay/contracts";
import { AppError } from "../src/errors.js";
import { characters, inventory, media, relationships } from "../src/db/schema.js";
import { LocalMediaStore } from "../src/media/store.js";
import {
  addInventory,
  adjustCharacterStats,
  adjustSkill,
  assignSkill,
  attachImage,
  buildTheme,
  commitTurn,
  createCampaign,
  createCharacter,
  createFaction,
  createItem,
  createSkill,
  defineStats,
  getCampaignContext,
  getCharacterById,
  getFactionById,
  getMediaFile,
  imageDownloadInternals,
  listEvents,
  listFactionPage,
  listRelationships,
  processImage,
  pruneOrphanedMedia,
  recordEvent,
  removeEntityImage,
  removeInventory,
  setCampaignTheme,
  setCharacterStats,
  setFactionMember,
  setFactionRelation,
  setFactionReputation,
  setRelationship,
  setWorldSection,
  setWorldTime,
  updateCampaign,
  updateCampaignSettings,
  updateCharacter,
  updateItem,
  updateSkill,
  uploadEntityImage,
} from "../src/index.js";
import { startTestDatabase, type TestDatabase } from "./test-db.js";

let testDb: TestDatabase;
let mediaDir: string;

beforeAll(async () => {
  testDb = await startTestDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-media-"));
}, 120_000);

afterAll(async () => {
  await testDb.stop();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
}, 30_000);

async function campaignFixture() {
  return createCampaign(testDb.handle.db, {
    name: "Test Crown",
    genre: "Dark fantasy",
    premise: "A test campaign.",
    worldYear: 12,
    worldDateLabel: "First Frost",
  });
}

describe("campaign and catalog updates", () => {
  it("updates campaign metadata, theme and world time", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const updated = await updateCampaign(db, {
      campaign: campaign.id,
      name: "Renamed Crown",
      premise: "Updated premise.",
      storySoFar: "A compact recap.",
    });
    expect(updated.name).toBe("Renamed Crown");
    expect(updated.storySoFar).toBe("A compact recap.");

    const themed = await setCampaignTheme(db, {
      campaign: campaign.id,
      theme: { preset: "ember" },
    });
    expect(themed.theme.preset).toBe("ember");

    const timed = await setWorldTime(db, {
      campaign: campaign.id,
      worldYear: 99,
      worldTimeOfDay: "night",
    });
    expect(timed.worldYear).toBe(99);
    expect(timed.worldTimeOfDay).toBe("night");
  });

  it("updates character, skill and item metadata", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
    });
    const skill = await createSkill(db, { campaign: campaign.id, name: "Stealth" });
    const item = await createItem(db, { campaign: campaign.id, name: "Torch" });

    const changed = await updateCharacter(db, {
      campaign: campaign.id,
      character: pc.id,
      name: "Kael the Quiet",
      summary: "Changed.",
      importance: 5,
    });
    expect(changed.name).toBe("Kael the Quiet");
    expect(changed.importance).toBe(5);

    const skillView = await updateSkill(db, {
      campaign: campaign.id,
      skill: skill.id,
      name: "Silent Step",
      category: "Stealth",
    });
    expect(skillView.name).toBe("Silent Step");

    const itemView = await updateItem(db, {
      campaign: campaign.id,
      item: item.id,
      name: "Old Torch",
      rarity: "rare",
    });
    expect(itemView.name).toBe("Old Torch");
    expect(itemView.imageAttribution).toBeNull();
  });

  it("clears nullable character and campaign long text", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
      description: "Long description.",
      personality: "Reserved.",
    });

    const cleared = await updateCharacter(db, {
      campaign: campaign.id,
      character: pc.id,
      description: null,
      personality: null,
    });
    expect(cleared.description).toBeNull();
    expect(cleared.personality).toBeNull();

    const clearedCampaign = await updateCampaign(db, {
      campaign: campaign.id,
      premise: null,
      storySoFar: null,
    });
    expect(clearedCampaign.premise).toBeNull();
    expect(clearedCampaign.storySoFar).toBeNull();
  });
});

describe("campaign memory", () => {
  it("commits a turn atomically and hides turns from the default timeline", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
      summary: "Test PC",
    });
    const npc = await createCharacter(db, {
      campaign: campaign.id,
      name: "Mira",
      role: "npc",
      summary: "Test NPC",
    });
    await defineStats(db, [
      { key: "hp", name: "Health", minValue: 0, maxValue: 20, defaultValue: 20 },
    ]);
    await setCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "hp", value: 20, maxValue: 20 }],
    });
    await setRelationship(db, {
      campaign: campaign.id,
      from: pc.name,
      to: npc.name,
      kind: "informant",
      affinity: 10,
      trust: 20,
    });
    await recordEvent(db, {
      campaign: campaign.id,
      title: "The meeting",
      summary: "They met at the docks.",
      participants: [pc.name, npc.name],
      importance: 3,
    });

    const result = await commitTurn(db, {
      campaign: campaign.id,
      summary: "Kael takes a hit and buys Mira's trust.",
      participants: [pc.name],
      changes: [
        { op: "stat", character: pc.name, key: "hp", delta: -4 },
        { op: "relationship", from: pc.name, to: npc.name, trustDelta: 15 },
        { op: "time", worldTimeOfDay: "night" },
      ],
    });
    expect(result.applied).toBe(3);

    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe(16);
    expect(sheet.relationships[0]?.trust).toBe(35);

    const defaultTimeline = await listEvents(db, { campaign: campaign.id });
    expect(defaultTimeline.items.every((event) => event.kind !== "turn")).toBe(true);
    expect(defaultTimeline.items).toHaveLength(1);

    const fullTimeline = await listEvents(db, {
      campaign: campaign.id,
      includeTurns: true,
    });
    expect(fullTimeline.items).toHaveLength(2);
    expect(fullTimeline.items.some((event) => event.kind === "turn")).toBe(true);

    const context = await getCampaignContext(db, campaign.id, campaign.id, { recentEvents: 5 });
    expect(context.campaign.worldTimeOfDay).toBe("night");
    expect(context.latestTurn?.id).toBe(result.eventId);
    expect(context.counts.characters).toBe(2);
  });

  it("resolves characters by aliases through the SQL lookup", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    await createCharacter(db, {
      campaign: campaign.id,
      name: "Mira Voss",
      role: "npc",
      aliases: ["The Blade"],
    });
    const sheet = await getCharacterById(db, campaign.id, "the blade");
    expect(sheet.name).toBe("Mira Voss");
  });

  it("keeps high-importance key NPCs beyond the first alphabetical page", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    await db.insert(characters).values([
      ...Array.from({ length: 100 }, (_, index) => ({
        campaignId: campaign.id,
        name: `Aardvark ${String(index).padStart(3, "0")}`,
        role: "npc" as const,
        importance: 1,
      })),
      { campaignId: campaign.id, name: "Zed the Unseen", role: "npc" as const, importance: 5 },
    ]);

    const context = await getCampaignContext(db, campaign.id, campaign.id, {
      includePcs: false,
    });
    expect(context.keyNpcs.some((character) => character.name === "Zed the Unseen")).toBe(true);
  });

  it("keeps one key NPC row when the default PC has multiple relationship kinds", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await createCharacter(db, { campaign: campaign.id, name: "Mira", role: "npc", importance: 5 });
    await createCharacter(db, { campaign: campaign.id, name: "Bram", role: "npc", importance: 4 });
    await setRelationship(db, {
      campaign: campaign.id,
      from: pc.name,
      to: "Mira",
      kind: "informant",
      affinity: 60,
    });
    await setRelationship(db, {
      campaign: campaign.id,
      from: pc.name,
      to: "Mira",
      kind: "rival",
      affinity: -80,
    });

    const context = await getCampaignContext(db, campaign.id, campaign.id, {
      includePcs: false,
    });
    const names = context.keyNpcs.map((character) => character.name);
    expect(names.filter((name) => name === "Mira")).toHaveLength(1);
    expect(names).toContain("Bram");
  });

  it("does not apply the same committed turn twice", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
    });
    await defineStats(db, [
      { key: "hp", name: "Health", minValue: 0, maxValue: 20, defaultValue: 20 },
    ]);
    await setCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "hp", value: 20, maxValue: 20 }],
    });
    const input = {
      campaign: campaign.id,
      summary: "Kael takes a hit.",
      changes: [{ op: "stat" as const, character: pc.name, key: "hp", delta: -4 }],
    };

    const first = await commitTurn(db, input, campaign.id, { sessionRef: "session-a" });
    const retry = await commitTurn(db, input, campaign.id, { sessionRef: "session-a" });
    expect(first.deduplicated).not.toBe(true);
    expect(retry.deduplicated).toBe(true);
    expect(retry.eventId).toBe(first.eventId);

    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe(16);
    const turns = await listEvents(db, { campaign: campaign.id, includeTurns: true });
    expect(turns.items).toHaveLength(1);
  });

  it("deduplicates a retry when the campaign reference changes", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await defineStats(db, [
      { key: "hp", name: "Health", minValue: 0, maxValue: 20, defaultValue: 20 },
    ]);
    await setCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "hp", value: 20, maxValue: 20 }],
    });
    const base = {
      summary: "A retry with another campaign reference.",
      changes: [{ op: "stat" as const, character: pc.name, key: "hp", delta: -3 }],
    };

    const first = await commitTurn(db, { ...base, campaign: campaign.slug }, campaign.id, {
      sessionRef: "session-ref-change",
    });
    const retry = await commitTurn(db, { ...base, campaign: campaign.id }, campaign.id, {
      sessionRef: "session-ref-change",
    });
    expect(retry.deduplicated).toBe(true);
    expect(retry.eventId).toBe(first.eventId);
    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe(17);
  });

  it("rejects oversized turn change payloads", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const content = "x".repeat(40_000);
    await expect(
      commitTurn(db, {
        campaign: campaign.id,
        summary: "Too much world state.",
        changes: [
          { op: "worldSection", title: "One", content },
          { op: "worldSection", title: "Two", content },
        ],
      }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("deduplicates a retry even without a session reference", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await defineStats(db, [
      { key: "hp", name: "Health", minValue: 0, maxValue: 20, defaultValue: 20 },
    ]);
    await setCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "hp", value: 20, maxValue: 20 }],
    });
    const input = {
      campaign: campaign.id,
      summary: "A stateless retry.",
      changes: [{ op: "stat" as const, character: pc.name, key: "hp", delta: -5 }],
    };

    const first = await commitTurn(db, input, campaign.id);
    const retry = await commitTurn(db, input, campaign.id);
    expect(first.deduplicated).not.toBe(true);
    expect(retry.deduplicated).toBe(true);
    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe(15);
  });

  it("deduplicates curated events with a clientEventId", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const input = {
      campaign: campaign.id,
      clientEventId: "scene-1",
      title: "The meeting",
      summary: "They met at the docks.",
    };

    const first = await recordEvent(db, input);
    const retry = await recordEvent(db, input);
    expect(retry.id).toBe(first.id);
    const page = await listEvents(db, { campaign: campaign.id });
    expect(page.items).toHaveLength(1);
  });

  it("rolls back the whole turn when any change is invalid", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, {
      campaign: campaign.id,
      name: "Kael",
      role: "pc",
    });
    await defineStats(db, [
      { key: "hp", name: "Health", minValue: 0, maxValue: 20, defaultValue: 20 },
    ]);
    await setCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "hp", value: 20, maxValue: 20 }],
    });

    await expect(
      commitTurn(db, {
        campaign: campaign.id,
        summary: "A broken commit.",
        changes: [
          { op: "stat", character: pc.name, key: "hp", delta: -5 },
          { op: "stat", character: pc.name, key: "missing", delta: -1 },
        ],
      }),
    ).rejects.toBeInstanceOf(AppError);

    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe(20);
    const timeline = await listEvents(db, { campaign: campaign.id, includeTurns: true });
    expect(timeline.items).toHaveLength(0);
  });

  it("supports stats, skills and inventory changes", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const skill = await createSkill(db, {
      campaign: campaign.id,
      name: "Shadowstep",
      icon: "🌒",
    });
    const item = await createItem(db, {
      campaign: campaign.id,
      name: "Token",
      icon: "🪙",
    });
    await defineStats(db, [
      { key: "will", name: "Will", minValue: 0, maxValue: 10, defaultValue: 5 },
    ]);
    await adjustCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "will", delta: 3 }],
    });
    await assignSkill(db, {
      campaign: campaign.id,
      character: pc.name,
      skill: skill.name,
      mastery: 40,
    });
    await adjustSkill(db, {
      campaign: campaign.id,
      character: pc.name,
      skill: skill.name,
      delta: 40,
    });
    await addInventory(db, {
      campaign: campaign.id,
      character: pc.name,
      item: item.name,
      quantity: 2,
    });

    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "will")?.value).toBe(8);
    expect(sheet.skills[0]?.mastery).toBe(80);
    expect(sheet.skills[0]?.rank).toBe("Expert");
    expect(sheet.inventory[0]?.quantity).toBe(2);

    const decremented = await removeInventory(db, {
      campaign: campaign.id,
      character: pc.name,
      item: item.name,
      quantity: 1,
    });
    expect(decremented[0]?.quantity).toBe(1);
    const cleared = await removeInventory(db, {
      campaign: campaign.id,
      character: pc.name,
      item: item.name,
    });
    expect(cleared).toHaveLength(0);
  });

  it("caps inventory quantities in turn commits and over-removal", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const item = await createItem(db, { campaign: campaign.id, name: "Token" });
    const ration = await createItem(db, { campaign: campaign.id, name: "Ration" });
    await addInventory(db, {
      campaign: campaign.id,
      character: pc.name,
      item: item.name,
      quantity: 1_000_000,
    });
    await addInventory(db, {
      campaign: campaign.id,
      character: pc.name,
      item: ration.name,
      quantity: 1,
    });

    await expect(
      commitTurn(db, {
        campaign: campaign.id,
        summary: "Overfill the stack.",
        changes: [{ op: "inventory", character: pc.name, item: item.name, quantityDelta: 1 }],
      }),
    ).rejects.toBeInstanceOf(AppError);

    await expect(
      removeInventory(db, {
        campaign: campaign.id,
        character: pc.name,
        item: ration.name,
        quantity: 2,
      }),
    ).rejects.toBeInstanceOf(AppError);
    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.inventory.find((entry) => entry.name === "Token")?.quantity).toBe(1_000_000);
    expect(sheet.inventory.find((entry) => entry.name === "Ration")?.quantity).toBe(1);
  });

  it("can explicitly unequip an inventory stack", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const item = await createItem(db, { campaign: campaign.id, name: "Blade" });
    await addInventory(db, {
      campaign: campaign.id,
      character: pc.name,
      item: item.name,
      equipped: true,
    });
    const equipped = await getCharacterById(db, campaign.id, pc.name);
    expect(equipped.inventory[0]?.equipped).toBe(true);

    const unequipped = await addInventory(db, {
      campaign: campaign.id,
      character: pc.name,
      item: item.name,
      equipped: false,
    });
    expect(unequipped[0]?.equipped).toBe(false);
  });
});

describe("relationships", () => {
  it("updates an existing relationship when kind is omitted", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await createCharacter(db, { campaign: campaign.id, name: "Mira", role: "npc" });
    await setRelationship(db, {
      campaign: campaign.id,
      from: pc.name,
      to: "Mira",
      kind: "informant",
      affinity: 10,
      trust: 20,
    });

    const updated = await setRelationship(db, {
      campaign: campaign.id,
      from: pc.name,
      to: "Mira",
      affinity: 30,
    });
    expect(updated.kind).toBe("informant");
    expect(updated.affinity).toBe(30);
    expect(updated.trust).toBe(20);

    const page = await listRelationships(db, { campaign: campaign.id });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.kind).toBe("informant");
  });

  it("requires a kind when the character pair has multiple relationships", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await createCharacter(db, { campaign: campaign.id, name: "Mira", role: "npc" });
    await setRelationship(db, {
      campaign: campaign.id,
      from: pc.name,
      to: "Mira",
      kind: "informant",
    });
    await setRelationship(db, {
      campaign: campaign.id,
      from: pc.name,
      to: "Mira",
      kind: "rival",
    });

    await expect(
      setRelationship(db, { campaign: campaign.id, from: pc.name, to: "Mira", affinity: 5 }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("paginates relationship edges", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await createCharacter(db, { campaign: campaign.id, name: "Mira", role: "npc" });
    await createCharacter(db, { campaign: campaign.id, name: "Bram", role: "npc" });
    await setRelationship(db, { campaign: campaign.id, from: pc.name, to: "Mira", kind: "ally" });
    await setRelationship(db, { campaign: campaign.id, from: pc.name, to: "Bram", kind: "ally" });

    const first = await listRelationships(db, { campaign: campaign.id, limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeTruthy();
    const second = await listRelationships(db, {
      campaign: campaign.id,
      limit: 1,
      cursor: first.nextCursor!,
    });
    expect(second.items).toHaveLength(1);
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
  });
});

describe("campaign integrity", () => {
  it("rejects cross-campaign relationships at the database layer", async () => {
    const db = testDb.handle.db;
    const first = await campaignFixture();
    const second = await createCampaign(db, { name: "Other Crown" });
    const firstPc = await createCharacter(db, {
      campaign: first.id,
      name: "Kael",
      role: "pc",
    });
    const secondPc = await createCharacter(db, {
      campaign: second.id,
      name: "Mira",
      role: "npc",
    });

    try {
      await db.insert(relationships).values({
        campaignId: first.id,
        fromCharacterId: firstPc.id,
        toCharacterId: secondPc.id,
        kind: "impossible",
      });
      throw new Error("cross-campaign relationship insert unexpectedly succeeded");
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause;
      expect(`${String(error)} ${String(cause)}`).toMatch(/cross-campaign/i);
    }
  });

  it("rejects cross-campaign inventory provenance at the database layer", async () => {
    const db = testDb.handle.db;
    const first = await campaignFixture();
    const second = await createCampaign(db, { name: "Other Crown" });
    const firstPc = await createCharacter(db, {
      campaign: first.id,
      name: "Kael",
      role: "pc",
    });
    const item = await createItem(db, { campaign: first.id, name: "Relic" });
    const foreignEvent = await recordEvent(db, {
      campaign: second.id,
      title: "Elsewhere",
      summary: "An event in another campaign.",
    });

    try {
      await db.insert(inventory).values({
        characterId: firstPc.id,
        itemId: item.id,
        acquiredEventId: foreignEvent.id,
      });
      throw new Error("cross-campaign inventory insert unexpectedly succeeded");
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause;
      expect(`${String(error)} ${String(cause)}`).toMatch(/cross-campaign/i);
    }
  });
});

describe("factions", () => {
  it("tracks membership, relations and standing", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const guild = await createFaction(db, {
      campaign: campaign.id,
      name: "Harbor Guild",
      influence: 60,
    });
    await createFaction(db, {
      campaign: campaign.id,
      name: "Ashen Crown",
      influence: 80,
    });
    await setFactionMember(db, {
      campaign: campaign.id,
      faction: guild.name,
      character: pc.name,
      rank: "associate",
    });
    await setFactionReputation(db, {
      campaign: campaign.id,
      faction: guild.name,
      character: pc.name,
      standing: -15,
      notes: "Useful but watched.",
    });
    await setFactionRelation(db, {
      campaign: campaign.id,
      from: guild.name,
      to: "Ashen Crown",
      kind: "rival",
      affinity: -40,
      notes: "The crown wants the ledger.",
    });

    const detail = await getFactionById(db, campaign.id, guild.id);
    expect(detail.members[0]?.characterName).toBe("Kael");
    expect(detail.reputations[0]?.standing).toBe(-15);
    expect(detail.relations[0]?.fromName).toBe("Harbor Guild");
    expect(detail.relations[0]?.toName).toBe("Ashen Crown");
    expect(detail.relations[0]?.kind).toBe("rival");

    const list = await listFactionPage(db, { campaign: campaign.id });
    expect(list.items.find((faction) => faction.name === "Harbor Guild")?.standing).toBe(-15);
    expect(list.items.find((faction) => faction.name === "Ashen Crown")?.standing).toBeNull();

    await setFactionMember(db, {
      campaign: campaign.id,
      faction: guild.name,
      character: pc.name,
      status: "former",
    });
    await setFactionMember(db, {
      campaign: campaign.id,
      faction: guild.name,
      character: pc.name,
      rank: "captain",
    });
    await setFactionReputation(db, {
      campaign: campaign.id,
      faction: guild.name,
      character: pc.name,
      notes: "Still watched.",
    });
    await setFactionRelation(db, {
      campaign: campaign.id,
      from: guild.name,
      to: "Ashen Crown",
      notes: "The crown still wants the ledger.",
    });

    const partial = await getFactionById(db, campaign.id, guild.id);
    expect(partial.members[0]?.status).toBe("former");
    expect(partial.members[0]?.rank).toBe("captain");
    expect(partial.reputations[0]?.standing).toBe(-15);
    expect(partial.relations[0]?.kind).toBe("rival");
    expect(partial.relations[0]?.affinity).toBe(-40);
  });
});

describe("stat definitions", () => {
  it("preserves omitted fields when updating an existing definition", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    await defineStats(db, [
      {
        campaign: campaign.id,
        key: "hp",
        name: "Health",
        description: "Physical resilience.",
        category: "Vitals",
        minValue: 0,
        maxValue: 20,
        defaultValue: 18,
        sortOrder: 3,
      },
    ]);

    const [updated] = await defineStats(db, [
      { campaign: campaign.id, key: "hp", name: "Health", maxValue: 25 },
    ]);
    expect(updated).toMatchObject({
      key: "hp",
      name: "Health",
      description: "Physical resilience.",
      category: "Vitals",
      minValue: 0,
      maxValue: 25,
      defaultValue: 18,
      sortOrder: 3,
    });
  });

  it("rejects a batch that references different campaigns", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const other = await createCampaign(db, { name: "Other Crown" });

    await expect(
      defineStats(db, [
        { campaign: campaign.id, key: "hp", name: "Health" },
        { campaign: other.id, key: "mana", name: "Mana" },
      ]),
    ).rejects.toThrow(/same campaign/i);
  });

  it("rejects a range change that would strand existing values", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await defineStats(db, [
      { key: "hp", name: "Health", minValue: 0, maxValue: 20, defaultValue: 20 },
    ]);
    await setCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "hp", value: 20, maxValue: 20 }],
    });

    await expect(
      defineStats(db, [{ key: "hp", name: "Health", minValue: 0, maxValue: 10, defaultValue: 10 }]),
    ).rejects.toBeInstanceOf(AppError);

    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe(20);
  });

  it("rejects a turn stat max below the definition minimum", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await defineStats(db, [
      { key: "hp", name: "Health", minValue: 0, maxValue: 20, defaultValue: 20 },
    ]);

    await expect(
      commitTurn(db, {
        campaign: campaign.id,
        summary: "An invalid negative max.",
        changes: [{ op: "stat", character: pc.name, key: "hp", value: -5, maxValue: -5 }],
      }),
    ).rejects.toBeInstanceOf(AppError);

    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe(20);
  });

  it("repairs per-character maxima when a definition range shrinks", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await defineStats(db, [
      { key: "hp", name: "Health", minValue: 0, maxValue: 20, defaultValue: 20 },
    ]);
    await setCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "hp", value: 5, maxValue: 20 }],
    });

    await defineStats(db, [
      { key: "hp", name: "Health", minValue: 0, maxValue: 10, defaultValue: 5 },
    ]);
    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "hp")?.maxValue).toBe(10);
  });

  it("clears a per-character max and allows a value above the old cap", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await defineStats(db, [
      { key: "hp", name: "Health", minValue: 0, maxValue: 100, defaultValue: 20 },
    ]);
    await setCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "hp", value: 20, maxValue: 20 }],
    });

    const updated = await setCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "hp", value: 25, maxValue: null }],
    });
    expect(updated.find((stat) => stat.key === "hp")).toMatchObject({
      value: 25,
      maxValue: null,
    });

    await commitTurn(db, {
      campaign: campaign.id,
      summary: "The hero pushes past the old limit.",
      changes: [{ op: "stat", character: pc.name, key: "hp", value: 30, maxValue: null }],
    });
    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "hp")).toMatchObject({
      value: 30,
      maxValue: null,
    });
  });

  it("rejects a stat max below the requested value consistently", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await defineStats(db, [
      { key: "hp", name: "Health", minValue: 0, maxValue: 100, defaultValue: 20 },
    ]);

    await expect(
      setCharacterStats(db, {
        campaign: campaign.id,
        character: pc.name,
        stats: [{ key: "hp", value: 50, maxValue: 20 }],
      }),
    ).rejects.toBeInstanceOf(AppError);

    await expect(
      commitTurn(db, {
        campaign: campaign.id,
        summary: "An invalid max.",
        changes: [{ op: "stat", character: pc.name, key: "hp", value: 50, maxValue: 20 }],
      }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("rejects stat bounds outside the supported integer range", async () => {
    const db = testDb.handle.db;
    await campaignFixture();
    await expect(
      defineStats(db, [
        { key: "huge", name: "Huge", minValue: 0, maxValue: 3_000_000_000, defaultValue: 0 },
      ]),
    ).rejects.toThrow();
  });
});

describe("world sections", () => {
  it("upserts by title key", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    await setWorldSection(db, {
      campaign: campaign.id,
      title: "Open threads",
      content: "First version.",
    });
    await setWorldSection(db, {
      campaign: campaign.id,
      title: "Open threads",
      content: "Second version.",
    });
    const context = await getCampaignContext(db, campaign.id, campaign.id, { includePcs: false });
    expect(context.worldSections).toHaveLength(1);
    expect(context.worldSections[0]?.content).toBe("Second version.");
  });

  it("preserves the icon when updating section content", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    await setWorldSection(db, {
      campaign: campaign.id,
      title: "Open threads",
      icon: "🕯️",
      content: "First version.",
    });
    await setWorldSection(db, {
      campaign: campaign.id,
      title: "Open threads",
      content: "Second version.",
    });
    const context = await getCampaignContext(db, campaign.id, campaign.id, { includePcs: false });
    expect(context.worldSections[0]?.icon).toBe("🕯️");
  });

  it("renames a section by id without creating a duplicate", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const section = await setWorldSection(db, {
      campaign: campaign.id,
      title: "Open threads",
      icon: "🕯️",
      content: "First version.",
    });
    await setWorldSection(db, {
      campaign: campaign.id,
      id: section.id,
      title: "Active threads",
      content: "Renamed.",
    });
    const context = await getCampaignContext(db, campaign.id, campaign.id, { includePcs: false });
    expect(context.worldSections).toHaveLength(1);
    expect(context.worldSections[0]?.title).toBe("Active threads");
    expect(context.worldSections[0]?.key).toBe(section.key);
    expect(context.worldSections[0]?.icon).toBe("🕯️");
  });
});

describe("themes", () => {
  it("merges partial custom palettes with the existing colors", () => {
    const base = { ...DEFAULT_THEME, accent: "#f5c56b" };
    const next = buildTheme({ accent: "#8fa3b8" }, base);
    expect(next.background).toBe(base.background);
    expect(next.surface).toBe(base.surface);
    expect(next.accent).toBe("#8fa3b8");
    expect(next.preset).toBe("custom");
  });
});

describe("image safety", () => {
  it("rejects SVG and accepts supported raster formats", async () => {
    await expect(
      processImage(
        Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>',
        ),
        "portrait",
      ),
    ).rejects.toThrow(/Unsupported image format/);

    const png = await sharp({
      create: {
        width: 20,
        height: 20,
        channels: 4,
        background: { r: 20, g: 30, b: 40, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const processed = await processImage(png, "portrait");
    expect(processed.mimeType).toBe("image/webp");
    expect(processed.byteSize).toBe(
      processed.variants.full.length +
        processed.variants.card.length +
        processed.variants.thumb.length,
    );
  });

  it("classifies private, mapped and public addresses", () => {
    for (const address of [
      "127.0.0.1",
      "10.0.0.1",
      "169.254.169.254",
      "::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "fd00::1",
      "fe80::1",
    ]) {
      expect(imageDownloadInternals.isPublicAddress(address)).toBe(false);
    }
    expect(imageDownloadInternals.isPublicAddress("8.8.8.8")).toBe(true);
    expect(imageDownloadInternals.isPublicAddress("2001:4860:4860::8888")).toBe(true);
  });
});

describe("media", () => {
  it("stores variants, rejects agent images for PCs, and allows user uploads", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const store = new LocalMediaStore(mediaDir);
    const image = await sharp({
      create: {
        width: 600,
        height: 800,
        channels: 4,
        background: { r: 80, g: 60, b: 100, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        {
          entityType: "character",
          entity: pc.name,
          imageUrl: "https://example.com/portrait.png",
        },
      ),
    ).rejects.toBeInstanceOf(AppError);

    const noAuto = await createCampaign(db, { name: "No Auto Art", autoImagesEnabled: false });
    await createCharacter(db, { campaign: noAuto.id, name: "Mira", role: "npc" });
    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        {
          campaign: noAuto.id,
          entityType: "character",
          entity: "Mira",
          imageUrl: "https://example.com/portrait.png",
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const uploaded = await uploadEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.name, buffer: image },
    );
    expect(uploaded.variants.card).toContain("/media/");
    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.imageUrl).toContain("/media/");

    const file = await getMediaFile(db, store, uploaded.id, "card");
    expect(file?.data.byteLength).toBeGreaterThan(0);
    expect(file?.contentType).toBe("image/webp");

    await removeEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.name },
      campaign.id,
      true,
    );
    const cleared = await getCharacterById(db, campaign.id, pc.name);
    expect(cleared.imageUrl).toBeNull();

    const [firstUpload, secondUpload] = await Promise.all([
      uploadEntityImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: pc.name, buffer: image },
      ),
      uploadEntityImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: pc.name, buffer: image },
      ),
    ]);
    expect(firstUpload.id).toBe(secondUpload.id);
    expect(await getMediaFile(db, store, firstUpload.id, "card")).not.toBeNull();

    const [row] = await db.select().from(media).where(eq(media.id, firstUpload.id)).limit(1);
    expect(row).toBeDefined();
    await store.removeDirectory(row!.storageKey);
    expect(await getMediaFile(db, store, firstUpload.id, "card")).toBeNull();
  });

  it("reconciles stale rows and orphan files", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const store = new LocalMediaStore(mediaDir);
    const image = await sharp({
      create: {
        width: 300,
        height: 400,
        channels: 4,
        background: { r: 20, g: 40, b: 60, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const uploaded = await uploadEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.name, buffer: image },
    );
    const [row] = await db.select().from(media).where(eq(media.id, uploaded.id)).limit(1);
    expect(row).toBeDefined();
    await store.removeDirectory(row!.storageKey);

    const removed = await pruneOrphanedMedia(db, store, { graceMs: 0 });
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await db.select().from(media).where(eq(media.id, uploaded.id))).toHaveLength(0);
    expect(await store.exists("portrait/ff/orphan/full.webp")).toBe(false);

    await store.put("portrait/ff/orphan/full.webp", Buffer.from("orphan"));
    await pruneOrphanedMedia(db, store, { graceMs: 0 });
    expect(await store.exists("portrait/ff/orphan/full.webp")).toBe(false);
  });

  it("counts a pruned media row once, not once per directory", async () => {
    const db = testDb.handle.db;
    const store = new LocalMediaStore(mediaDir);
    const [row] = await db
      .insert(media)
      .values({
        sha256: "d".repeat(64),
        storageKey: "portrait/dd/prune-count",
        kind: "portrait",
        origin: "upload",
        mimeType: "image/webp",
        width: 10,
        height: 10,
        byteSize: 100,
        variants: {},
      })
      .returning({ id: media.id });
    expect(row).toBeDefined();

    const removed = await pruneOrphanedMedia(db, store, { graceMs: 0 });
    expect(removed).toBe(1);
  });

  it("does not treat a future mtime as grace when grace is disabled", async () => {
    const db = testDb.handle.db;
    const store = new LocalMediaStore(mediaDir);
    const relative = "portrait/aa/future/full.webp";
    await store.put(relative, Buffer.from("future"));
    const future = new Date(Date.now() + 5_000);
    await utimes(store.resolvePath("portrait/aa/future"), future, future);

    await pruneOrphanedMedia(db, store, { graceMs: 0 });
    expect(await store.exists(relative)).toBe(false);
  });

  it("drops a media row when any variant is missing", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const store = new LocalMediaStore(mediaDir);
    const image = await sharp({
      create: {
        width: 300,
        height: 400,
        channels: 4,
        background: { r: 30, g: 50, b: 70, alpha: 1 },
      },
    })
      .png()
      .toBuffer();
    const uploaded = await uploadEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.name, buffer: image },
    );
    const [row] = await db.select().from(media).where(eq(media.id, uploaded.id)).limit(1);
    expect(row).toBeDefined();
    await store.remove(row!.variants.full!);

    const removed = await pruneOrphanedMedia(db, store, { graceMs: 0 });
    expect(removed).toBeGreaterThanOrEqual(1);
    expect(await db.select().from(media).where(eq(media.id, uploaded.id))).toHaveLength(0);
  });

  it("rejects uploads when the global media quota is exhausted", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const store = new LocalMediaStore(mediaDir);
    await db.insert(media).values({
      sha256: "f".repeat(64),
      storageKey: "portrait/ff/quota",
      kind: "portrait",
      origin: "generated",
      mimeType: "image/webp",
      width: 1,
      height: 1,
      byteSize: 512 * 1024 * 1024,
      variants: {},
    });
    const image = await sharp({
      create: {
        width: 200,
        height: 300,
        channels: 4,
        background: { r: 10, g: 20, b: 30, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    await expect(
      uploadEntityImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: pc.name, buffer: image },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await db.delete(media).where(eq(media.sha256, "f".repeat(64)));
  });
});

describe("media hardening", () => {
  it("does not write variants when the storage quota rejects an upload", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    await createCharacter(db, { campaign: campaign.id, name: "Quota NPC", role: "npc" });
    const store = new LocalMediaStore(mediaDir);

    const control = await sharp({
      create: { width: 2, height: 2, channels: 3, background: { r: 1, g: 2, b: 3 } },
    })
      .png()
      .toBuffer();
    await uploadEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: "Quota NPC", buffer: control },
    );

    await db.insert(media).values({
      sha256: "f".repeat(64),
      storageKey: `portrait/ff/${"f".repeat(64)}`,
      kind: "portrait",
      origin: "system",
      mimeType: "image/webp",
      width: 1,
      height: 1,
      byteSize: 600_000_000,
      variants: {},
    });

    const rejected = await sharp({
      create: { width: 3, height: 3, channels: 3, background: { r: 4, g: 5, b: 6 } },
    })
      .png()
      .toBuffer();
    const processed = await processImage(rejected, "portrait");
    await expect(
      uploadEntityImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: "Quota NPC", buffer: rejected },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(
      existsSync(join(mediaDir, "portrait", processed.sha256.slice(0, 2), processed.sha256)),
    ).toBe(false);
    expect(await db.select().from(media).where(eq(media.sha256, processed.sha256))).toHaveLength(0);

    const importPath = join(mediaDir, "attach-probe.png");
    await writeFile(importPath, rejected);
    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: "Quota NPC",
          imagePath: importPath,
        },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(
      existsSync(join(mediaDir, "portrait", processed.sha256.slice(0, 2), processed.sha256)),
    ).toBe(false);
  }, 120_000);

  it("denies agent remote images when no host is allowlisted and keeps local imports working", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    await createCharacter(db, { campaign: campaign.id, name: "Remote NPC", role: "npc" });
    const store = new LocalMediaStore(mediaDir);
    const image = await sharp({
      create: { width: 2, height: 2, channels: 3, background: { r: 7, g: 8, b: 9 } },
    })
      .png()
      .toBuffer();

    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir, imageAllowedHosts: [] },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: "Remote NPC",
          imageUrl: "https://example.com/x.png",
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const importPath = join(mediaDir, "local-probe.png");
    await writeFile(importPath, image);
    const attached = await attachImage(
      db,
      { mediaStore: store, importDir: mediaDir, imageAllowedHosts: [] },
      {
        campaign: campaign.id,
        entityType: "character",
        entity: "Remote NPC",
        imagePath: importPath,
      },
    );
    expect(attached.variants.card).toContain("/media/");
  }, 60_000);

  it("allows a per-campaign image host opt-out without weakening the private-address guard", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    await createCharacter(db, { campaign: campaign.id, name: "Allowlist NPC", role: "npc" });
    const store = new LocalMediaStore(mediaDir);
    expect(campaign.allowAnyImageHost).toBe(false);

    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir, imageAllowedHosts: [] },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: "Allowlist NPC",
          imageUrl: "https://example.com/x.png",
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const updated = await updateCampaignSettings(db, {
      campaign: campaign.id,
      allowAnyImageHost: true,
    });
    expect(updated.allowAnyImageHost).toBe(true);
    expect(updated.autoImagesEnabled).toBe(true);

    // The hostname allowlist is bypassed, but the download guard still rejects
    // private targets before any DNS or HTTP request.
    const privateAttempt = attachImage(
      db,
      { mediaStore: store, importDir: mediaDir, imageAllowedHosts: [] },
      {
        campaign: campaign.id,
        entityType: "character",
        entity: "Allowlist NPC",
        imageUrl: "https://127.0.0.1/x.png",
      },
    );
    await expect(privateAttempt).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(privateAttempt).rejects.toThrow(/private address/i);

    const partial = await updateCampaignSettings(db, {
      campaign: campaign.id,
      autoImagesEnabled: false,
    });
    expect(partial.autoImagesEnabled).toBe(false);
    expect(partial.allowAnyImageHost).toBe(true);
  }, 60_000);

  it("keeps the PC image guard sticky across role changes and only the user path bypasses it", async () => {
    const db = testDb.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Sticky PC", role: "pc" });
    const npc = await createCharacter(db, {
      campaign: campaign.id,
      name: "Sticky NPC",
      role: "npc",
    });
    const store = new LocalMediaStore(mediaDir);
    const image = await sharp({
      create: { width: 2, height: 2, channels: 3, background: { r: 10, g: 11, b: 12 } },
    })
      .png()
      .toBuffer();
    const importPath = join(mediaDir, "sticky.png");
    await writeFile(importPath, image);

    await updateCharacter(db, { campaign: campaign.id, character: pc.id, role: "npc" });
    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: pc.id, imagePath: importPath },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await updateCharacter(db, { campaign: campaign.id, character: npc.id, role: "pc" });
    await expect(
      attachImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        { campaign: campaign.id, entityType: "character", entity: npc.id, imagePath: importPath },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    const uploaded = await uploadEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.id, buffer: image },
    );
    await expect(
      removeEntityImage(
        db,
        { mediaStore: store, importDir: mediaDir },
        {
          campaign: campaign.id,
          entityType: "character",
          entity: pc.id,
        },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await removeEntityImage(
      db,
      { mediaStore: store, importDir: mediaDir },
      { campaign: campaign.id, entityType: "character", entity: pc.id },
      undefined,
      true,
    );
    expect(uploaded.id).toBeTruthy();
  }, 60_000);
});
