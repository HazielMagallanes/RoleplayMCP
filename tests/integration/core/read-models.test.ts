import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createCampaign,
  createCharacter,
  createFaction,
  getCampaignContext,
  getCampaignOverview,
  recordEvent,
  setWorldSection,
} from "@roleplay/core";

import { openSuiteDatabase, type SuiteDatabase } from "../../support/database.js";
let suite: SuiteDatabase;

beforeAll(async () => {
  suite = await openSuiteDatabase();
});

afterAll(async () => {
  await suite.close();
});

beforeEach(async () => {
  await suite.reset();
}, 30_000);

async function seedReadModel() {
  const db = suite.handle.db;
  const campaign = await createCampaign(db, {
    name: "Read Model Crown",
    premise: "Context and overview previews.",
  });
  const pc = await createCharacter(db, {
    campaign: campaign.id,
    name: "Kael",
    role: "pc",
    summary: "A player character.",
    backstory: "B".repeat(1_500),
  });
  await createCharacter(db, { campaign: campaign.id, name: "Mira", role: "npc" });
  await createFaction(db, { campaign: campaign.id, name: "Harbor Guild" });
  for (let index = 0; index < 4; index += 1) {
    await setWorldSection(db, {
      campaign: campaign.id,
      title: `Section ${index}`,
      content: "W".repeat(5_000),
    });
  }
  await recordEvent(db, {
    campaign: campaign.id,
    title: "Long event",
    summary: "A compact summary.",
    details: "E".repeat(5_000),
    participants: ["Kael"],
  });
  return { db, campaign, pc };
}

describe("campaign context read model", () => {
  it("previews context prose and notes truncated collections", async () => {
    const { db, campaign, pc } = await seedReadModel();
    const context = await getCampaignContext(db, campaign.slug);
    const details = context.recentEvents[0]?.details ?? "";
    expect(details.length).toBeLessThan(1_200);
    expect(details).not.toContain("E".repeat(1_100));
    expect(context.recentEvents[0]?.summary).toBe("A compact summary.");
    expect(context.worldSections.every((section) => section.content.length < 1_200)).toBe(true);
    expect(context.playerCharacters.map((character) => character.id)).toContain(pc.id);
    expect(context.playerCharacters[0]?.backstory?.length ?? 0).toBeLessThan(1_200);
    expect(context.keyNpcs.map((character) => character.name)).toContain("Mira");
    expect(context.factions.map((faction) => faction.name)).toContain("Harbor Guild");
    expect(context.counts).toMatchObject({ characters: 2, events: 1, factions: 1 });
    expect(context.truncated).toEqual(
      expect.arrayContaining(["worldSectionContent", "eventDetails", "characterText"]),
    );
  });

  it("honors section toggles so callers can request a minimal context", async () => {
    const { db, campaign } = await seedReadModel();
    const context = await getCampaignContext(db, campaign.id, undefined, {
      recentEvents: 0,
      includeFactions: false,
      includePcs: false,
      includeKeyNpcs: false,
      includeLatestTurn: false,
    });
    expect(context.playerCharacters).toEqual([]);
    expect(context.keyNpcs).toEqual([]);
    expect(context.factions).toEqual([]);
    expect(context.recentEvents).toEqual([]);
    expect(context.latestTurn).toBeNull();
    expect(context.worldSections).toHaveLength(4);
  });
});

describe("campaign overview read model", () => {
  it("caps sections, previews long prose and reports all truncation markers", async () => {
    const { db, campaign, pc } = await seedReadModel();
    const overview = await getCampaignOverview(db, campaign.slug);
    expect(overview.sections).toHaveLength(3);
    expect(overview.sections.every((section) => section.content.length < 4_200)).toBe(true);
    expect(overview.recentEvents[0]?.details?.length ?? 0).toBeLessThan(4_200);
    expect(overview.playerCharacters.map((character) => character.id)).toEqual([pc.id]);
    expect(overview.factions.map((faction) => faction.name)).toContain("Harbor Guild");
    expect(overview.truncated).toEqual(
      expect.arrayContaining(["worldSections", "worldSectionContent", "eventDetails"]),
    );
  });

  it("marks the overview PC list when it exceeds the card cap", async () => {
    const db = suite.handle.db;
    const campaign = await createCampaign(db, { name: "Many PCs Crown" });
    for (let index = 0; index < 21; index += 1) {
      await createCharacter(db, {
        campaign: campaign.id,
        name: `PC ${String(index).padStart(2, "0")}`,
        role: "pc",
      });
    }
    const overview = await getCampaignOverview(db, campaign.id);
    expect(overview.playerCharacters).toHaveLength(20);
    expect(overview.truncated).toContain("playerCharacters");
  });
});
