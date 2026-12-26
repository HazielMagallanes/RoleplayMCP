import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AppError,
  adjustCharacterStats,
  commitTurn,
  createCampaign,
  createCharacter,
  defineStats,
  getCampaignContext,
  getCharacterById,
  setCharacterStats,
  setWorldSection,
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

describe("stat definitions", () => {
  it("preserves omitted fields when updating an existing definition", async () => {
    const db = suite.handle.db;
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
      minValue: "0",
      maxValue: "25",
      defaultValue: "18",
      sortOrder: 3,
    });
  });

  it("rejects a batch that references different campaigns", async () => {
    const db = suite.handle.db;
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

    await expect(
      defineStats(db, [{ key: "hp", name: "Health", minValue: 0, maxValue: 10, defaultValue: 10 }]),
    ).rejects.toBeInstanceOf(AppError);

    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe("20");
  });

  it("rejects a turn stat max below the definition minimum", async () => {
    const db = suite.handle.db;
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
    expect(sheet.stats.find((stat) => stat.key === "hp")?.value).toBe("20");
  });

  it("repairs per-character maxima when a definition range shrinks", async () => {
    const db = suite.handle.db;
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
    expect(sheet.stats.find((stat) => stat.key === "hp")?.maxValue).toBe("10");
  });

  it("clears a per-character max and allows a value above the old cap", async () => {
    const db = suite.handle.db;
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
      value: "25",
      maxValue: null,
    });

    await commitTurn(db, {
      campaign: campaign.id,
      summary: "The hero pushes past the old limit.",
      changes: [{ op: "stat", character: pc.name, key: "hp", value: 30, maxValue: null }],
    });
    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "hp")).toMatchObject({
      value: "30",
      maxValue: null,
    });
  });

  it("rejects a stat max below the requested value consistently", async () => {
    const db = suite.handle.db;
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

  it("supports stat values above one million and full signed 64-bit bounds", async () => {
    const db = suite.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const [definition] = await defineStats(db, [
      {
        key: "power",
        name: "Power",
        minValue: "-9223372036854775808",
        maxValue: "9223372036854775807",
        defaultValue: "1000001",
      },
    ]);
    expect(definition).toMatchObject({
      minValue: "-9223372036854775808",
      maxValue: "9223372036854775807",
      defaultValue: "1000001",
    });

    const maximum = await setCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "power", value: "9223372036854775807", maxValue: "9223372036854775807" }],
    });
    expect(maximum.find((stat) => stat.key === "power")).toMatchObject({
      value: "9223372036854775807",
      maxValue: "9223372036854775807",
      minValue: "-9223372036854775808",
    });

    const adjusted = await adjustCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "power", delta: "-9223372036854775807" }],
    });
    expect(adjusted.find((stat) => stat.key === "power")?.value).toBe("0");

    const minimum = await setCharacterStats(db, {
      campaign: campaign.id,
      character: pc.name,
      stats: [{ key: "power", value: "-9223372036854775808", maxValue: null }],
    });
    expect(minimum.find((stat) => stat.key === "power")).toMatchObject({
      value: "-9223372036854775808",
      maxValue: null,
    });

    const committed = await commitTurn(db, {
      campaign: campaign.id,
      summary: "Power surges beyond one million.",
      changes: [
        {
          op: "stat",
          character: pc.name,
          key: "power",
          value: "1000001",
          maxValue: "9223372036854775807",
        },
      ],
    });
    expect(committed.applied).toBe(1);
    const sheet = await getCharacterById(db, campaign.id, pc.name);
    expect(sheet.stats.find((stat) => stat.key === "power")).toMatchObject({
      value: "1000001",
      maxValue: "9223372036854775807",
    });
  });

  it("rejects stat bounds outside the signed 64-bit range", async () => {
    const db = suite.handle.db;
    await campaignFixture();
    await expect(
      defineStats(db, [
        {
          key: "huge",
          name: "Huge",
          minValue: "0",
          maxValue: "9223372036854775808",
          defaultValue: "0",
        },
      ]),
    ).rejects.toThrow();
    await expect(
      defineStats(db, [
        {
          key: "tiny",
          name: "Tiny",
          minValue: "-9223372036854775809",
          maxValue: "0",
          defaultValue: "0",
        },
      ]),
    ).rejects.toThrow();
  });
});

describe("world sections", () => {
  it("upserts by title key", async () => {
    const db = suite.handle.db;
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
    const db = suite.handle.db;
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
    const db = suite.handle.db;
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
