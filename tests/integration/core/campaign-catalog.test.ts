import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createCampaign,
  createCharacter,
  createItem,
  createSkill,
  setCampaignTheme,
  setWorldTime,
  updateCampaign,
  updateCharacter,
  updateItem,
  updateSkill,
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

describe("campaign and catalog updates", () => {
  it("updates campaign metadata, theme and world time", async () => {
    const db = suite.handle.db;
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
    const db = suite.handle.db;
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
    const db = suite.handle.db;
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
