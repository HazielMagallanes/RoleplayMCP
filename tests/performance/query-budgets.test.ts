import {
  createCharacter,
  createFaction,
  createItem,
  createSkill,
  recordEvent,
  setWorldSection,
} from "@roleplay/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../support/database.js";
import { campaignWithPlayerFixture } from "../support/fixtures.js";
import { createSuiteApp, type SuiteApp } from "../support/web-app.js";

// Query counts are deterministic and machine-independent. A change that
// introduces an N+1 fetch or silently reloads a sheet should trip these
// budgets even when small fixtures still finish quickly.
const QUERY_BUDGETS = {
  overview: 20,
  characterList: 5,
  characterDetail: 12,
  factionDetail: 13,
  eventList: 6,
  world: 3,
};

const queries: string[] = [];
let suite: SuiteDatabase;
let web: SuiteApp;
let slug: string;

beforeAll(async () => {
  suite = await openSuiteDatabase({ onQuery: (query) => queries.push(query) });
  await suite.reset();
  web = await createSuiteApp(suite.handle.db);
  const { campaign } = await campaignWithPlayerFixture(suite.handle.db, {
    campaign: { name: "Query Budget Crown" },
  });
  slug = campaign.slug;
  await Promise.all(
    Array.from({ length: 30 }, (_, index) =>
      createCharacter(suite.handle.db, {
        campaign: campaign.id,
        name: `NPC ${String(index).padStart(2, "0")}`,
        role: "npc",
        summary: "A compact summary.",
      }),
    ),
  );
  const faction = await createFaction(suite.handle.db, {
    campaign: campaign.id,
    name: "Harbor Guild",
  });
  await createItem(suite.handle.db, { campaign: campaign.id, name: "Guild token" });
  await createSkill(suite.handle.db, { campaign: campaign.id, name: "Shadowstep" });
  await setWorldSection(suite.handle.db, {
    campaign: campaign.id,
    title: "Current situation",
    content: "The docks are flooded.",
  });
  for (let index = 0; index < 12; index += 1) {
    await recordEvent(suite.handle.db, {
      campaign: campaign.id,
      title: `Scene ${index}`,
      summary: "A compact scene.",
      participants: ["Kael"],
      factions: [faction.name],
    });
  }
  queries.length = 0;
}, 120_000);

afterAll(async () => {
  await web.close();
  await suite.close();
});

async function queryCount(url: string): Promise<number> {
  queries.length = 0;
  const response = await web.app.request(url);
  expect(response.status, url).toBe(200);
  await response.arrayBuffer();
  return queries.length;
}

describe("read query-count budgets", () => {
  it("keeps overview, detail and list reads within constant query budgets", async () => {
    const counts = {
      overview: await queryCount(`/api/campaigns/${slug}`),
      characterList: await queryCount(`/api/campaigns/${slug}/characters?limit=50`),
      characterDetail: await queryCount(`/api/campaigns/${slug}/characters/Kael`),
      factionDetail: await queryCount(`/api/campaigns/${slug}/factions/Harbor%20Guild`),
      eventList: await queryCount(`/api/campaigns/${slug}/events?limit=20`),
      world: await queryCount(`/api/campaigns/${slug}/world`),
    };
    for (const [name, count] of Object.entries(counts)) {
      expect(count, name).toBeLessThanOrEqual(QUERY_BUDGETS[name as keyof typeof QUERY_BUDGETS]);
    }
  });
});
