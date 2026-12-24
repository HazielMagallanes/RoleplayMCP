import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createCampaign,
  createCharacter,
  createFaction,
  createItem,
  createSkill,
  listCharacters,
  listEvents,
  listFactionPage,
  listItemPage,
  listRelationships,
  listSkillPage,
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

async function fixture() {
  const campaign = await createCampaign(suite.handle.db, { name: "Pagination Crown" });
  await createCharacter(suite.handle.db, { campaign: campaign.id, name: "Kael", role: "pc" });
  return campaign;
}

describe("pagination contracts", () => {
  it("continues importance-sorted faction pages instead of silently stopping", async () => {
    const campaign = await fixture();
    await createFaction(suite.handle.db, {
      campaign: campaign.id,
      name: "High",
      importance: 5,
    });
    await createFaction(suite.handle.db, {
      campaign: campaign.id,
      name: "Middle",
      importance: 4,
    });
    await createFaction(suite.handle.db, {
      campaign: campaign.id,
      name: "Low",
      importance: 3,
    });

    const first = await listFactionPage(suite.handle.db, {
      campaignId: campaign.id,
      sort: "importance",
      limit: 1,
    });
    expect(first.items.map((item) => item.name)).toEqual(["High"]);
    expect(first.nextCursor).toBeTruthy();

    const second = await listFactionPage(suite.handle.db, {
      campaignId: campaign.id,
      sort: "importance",
      limit: 1,
      cursor: first.nextCursor!,
    });
    expect(second.items.map((item) => item.name)).toEqual(["Middle"]);
  });

  const malformedCursorCases: Array<[string, (campaignId: string) => Promise<unknown>]> = [
    ["characters", (campaignId) => listCharacters(suite.handle.db, { campaignId, cursor: "e30" })],
    ["events", (campaignId) => listEvents(suite.handle.db, { campaignId, cursor: "e30" })],
    ["factions", (campaignId) => listFactionPage(suite.handle.db, { campaignId, cursor: "e30" })],
    [
      "items",
      (campaignId) => listItemPage(suite.handle.db, { campaign: campaignId, cursor: "e30" }),
    ],
    ["skills", (campaignId) => listSkillPage(suite.handle.db, campaignId, undefined, 50, "e30")],
    [
      "relationships",
      (campaignId) => listRelationships(suite.handle.db, { campaignId, cursor: "e30" }),
    ],
  ];

  it.each(malformedCursorCases)(
    "rejects a malformed %s cursor instead of returning page one",
    async (_name, call) => {
      const campaign = await fixture();
      await expect(call(campaign.id)).rejects.toThrow(/invalid cursor/i);
    },
  );

  it("escapes LIKE wildcards in search filters", async () => {
    const campaign = await fixture();
    await createCharacter(suite.handle.db, {
      campaign: campaign.id,
      name: "Mira Voss",
      role: "npc",
    });
    await createCharacter(suite.handle.db, {
      campaign: campaign.id,
      name: "Percent % Hero",
      role: "npc",
    });

    const page = await listCharacters(suite.handle.db, {
      campaignId: campaign.id,
      q: "%",
    });
    expect(page.items.map((item) => item.name)).toEqual(["Percent % Hero"]);
  });

  it("shortens long item and skill catalog text", async () => {
    const campaign = await fixture();
    const description = "d".repeat(5_000);
    const lore = "l".repeat(5_000);
    await createItem(suite.handle.db, {
      campaign: campaign.id,
      name: "Long Relic",
      description,
      lore,
    });
    await createSkill(suite.handle.db, {
      campaign: campaign.id,
      name: "Long Skill",
      description,
    });

    const items = await listItemPage(suite.handle.db, { campaign: campaign.id });
    const item = items.items.find((entry) => entry.name === "Long Relic");
    expect(item?.description?.length).toBeLessThan(description.length);
    expect(item?.lore?.length).toBeLessThan(lore.length);
    expect(item?.truncated).toEqual(expect.arrayContaining(["description", "lore"]));

    const skills = await listSkillPage(suite.handle.db, campaign.id);
    const skill = skills.items.find((entry) => entry.name === "Long Skill");
    expect(skill?.description?.length).toBeLessThan(description.length);
    expect(skill?.truncated).toContain("description");
  });

  it("matches character status and item filters case-insensitively", async () => {
    const campaign = await fixture();
    await createCharacter(suite.handle.db, {
      campaign: campaign.id,
      name: "Dead Hero",
      role: "npc",
      status: "Dead",
    });
    await createItem(suite.handle.db, {
      campaign: campaign.id,
      name: "Crown",
      rarity: "Rare",
      type: "Relic",
    });

    const characters = await listCharacters(suite.handle.db, {
      campaignId: campaign.id,
      status: "dead",
    });
    expect(characters.items.map((item) => item.name)).toContain("Dead Hero");

    const items = await listItemPage(suite.handle.db, {
      campaign: campaign.id,
      rarity: "rare",
      type: "relic",
    });
    expect(items.items.map((item) => item.name)).toEqual(["Crown"]);
  });
});
