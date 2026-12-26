import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AppError,
  addInventory,
  adjustCharacterStats,
  adjustSkill,
  assignSkill,
  characters,
  commitTurn,
  createCampaign,
  createCharacter,
  createItem,
  createSkill,
  defineStats,
  getCampaignContext,
  getCharacterById,
  listEvents,
  recordEvent,
  removeInventory,
  setCharacterStats,
  setRelationship,
} from "@roleplay/core";
import { openSuiteDatabase, type SuiteDatabase } from "../../support/database.js";

let suite: SuiteDatabase;
let mediaDir: string;

beforeAll(async () => {
  suite = await openSuiteDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-media-"));
}, 120_000);

afterAll(async () => {
  await suite.close();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await suite.reset();
}, 30_000);

async function campaignFixture() {
  return createCampaign(suite.handle.db, {
    name: "Test Crown",
    genre: "Dark fantasy",
    premise: "A test campaign.",
    worldYear: 12,
    worldDateLabel: "First Frost",
  });
}

describe("campaign memory", () => {
  it("commits a turn atomically and hides turns from the default timeline", async () => {
    const db = suite.handle.db;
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
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe("16");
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
    const db = suite.handle.db;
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
    const db = suite.handle.db;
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
    const db = suite.handle.db;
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
    const db = suite.handle.db;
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
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe("16");
    const turns = await listEvents(db, { campaign: campaign.id, includeTurns: true });
    expect(turns.items).toHaveLength(1);
  });

  it("deduplicates a retry when the campaign reference changes", async () => {
    const db = suite.handle.db;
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
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe("17");
  });

  it("rejects oversized turn change payloads", async () => {
    const db = suite.handle.db;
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
    const db = suite.handle.db;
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
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe("15");
  });

  it("deduplicates curated events with a clientEventId", async () => {
    const db = suite.handle.db;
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
    const db = suite.handle.db;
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
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe("20");
    const timeline = await listEvents(db, { campaign: campaign.id, includeTurns: true });
    expect(timeline.items).toHaveLength(0);
  });

  it("supports stats, skills and inventory changes", async () => {
    const db = suite.handle.db;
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
    expect(sheet.stats.find((stat) => stat.key === "will")?.value).toBe("8");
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
    const db = suite.handle.db;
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
    const db = suite.handle.db;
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
