import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createCampaign,
  createCharacter,
  createFaction,
  listCharacters,
  listEvents,
  listFactionPage,
  listItemPage,
  listRelationships,
  listSkillPage,
} from "../src/index.js";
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

async function fixture() {
  const campaign = await createCampaign(testDb.handle.db, { name: "Pagination Crown" });
  await createCharacter(testDb.handle.db, { campaign: campaign.id, name: "Kael", role: "pc" });
  return campaign;
}

describe("pagination contracts", () => {
  it("continues importance-sorted faction pages instead of silently stopping", async () => {
    const campaign = await fixture();
    await createFaction(testDb.handle.db, {
      campaign: campaign.id,
      name: "High",
      importance: 5,
    });
    await createFaction(testDb.handle.db, {
      campaign: campaign.id,
      name: "Middle",
      importance: 4,
    });
    await createFaction(testDb.handle.db, {
      campaign: campaign.id,
      name: "Low",
      importance: 3,
    });

    const first = await listFactionPage(testDb.handle.db, {
      campaignId: campaign.id,
      sort: "importance",
      limit: 1,
    });
    expect(first.items.map((item) => item.name)).toEqual(["High"]);
    expect(first.nextCursor).toBeTruthy();

    const second = await listFactionPage(testDb.handle.db, {
      campaignId: campaign.id,
      sort: "importance",
      limit: 1,
      cursor: first.nextCursor!,
    });
    expect(second.items.map((item) => item.name)).toEqual(["Middle"]);
  });

  const malformedCursorCases: Array<[string, (campaignId: string) => Promise<unknown>]> = [
    ["characters", (campaignId) => listCharacters(testDb.handle.db, { campaignId, cursor: "e30" })],
    ["events", (campaignId) => listEvents(testDb.handle.db, { campaignId, cursor: "e30" })],
    ["factions", (campaignId) => listFactionPage(testDb.handle.db, { campaignId, cursor: "e30" })],
    [
      "items",
      (campaignId) => listItemPage(testDb.handle.db, { campaign: campaignId, cursor: "e30" }),
    ],
    ["skills", (campaignId) => listSkillPage(testDb.handle.db, campaignId, undefined, 50, "e30")],
    [
      "relationships",
      (campaignId) => listRelationships(testDb.handle.db, { campaignId, cursor: "e30" }),
    ],
  ];

  it.each(malformedCursorCases)(
    "rejects a malformed %s cursor instead of returning page one",
    async (_name, call) => {
      const campaign = await fixture();
      await expect(call(campaign.id)).rejects.toThrow(/invalid cursor/i);
    },
  );
});
