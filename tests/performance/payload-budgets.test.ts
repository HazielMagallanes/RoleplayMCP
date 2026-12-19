import { createCharacter, recordEvent, setWorldSection } from "@roleplay/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../support/database.js";
import { campaignFixture } from "../support/fixtures.js";
import { createSuiteApp, type SuiteApp } from "../support/web-app.js";

// Regression ceilings, not latency targets. They protect the bounded response
// shapes that keep large campaigns cheap to render and transfer on every read.
const OVERVIEW_BYTES = 48 * 1024;
const LIST_PAGE_BYTES = 64 * 1024;
const PROSE_PAGE_BYTES = 128 * 1024;

let suite: SuiteDatabase;
let web: SuiteApp;
let slug: string;

beforeAll(async () => {
  suite = await openSuiteDatabase();
  await suite.reset();
  web = await createSuiteApp(suite.handle.db);
  const campaign = await campaignFixture(suite.handle.db, {
    name: "Performance Crown",
    premise: "A large campaign for bounded reads.",
  });
  slug = campaign.slug;

  await createCharacter(suite.handle.db, {
    campaign: campaign.id,
    name: "Kael",
    role: "pc",
    backstory: "B".repeat(8_000),
  });
  await Promise.all(
    Array.from({ length: 120 }, (_, index) =>
      createCharacter(suite.handle.db, {
        campaign: campaign.id,
        name: `NPC ${String(index).padStart(3, "0")}`,
        role: "npc",
        summary: "A compact secondary character summary.",
        backstory: "B".repeat(2_000),
      }),
    ),
  );
  for (let index = 0; index < 4; index += 1) {
    await setWorldSection(suite.handle.db, {
      campaign: campaign.id,
      title: `Section ${index}`,
      content: "W".repeat(4_000),
    });
  }
  for (let index = 0; index < 25; index += 1) {
    await recordEvent(suite.handle.db, {
      campaign: campaign.id,
      title: `Event ${index}`,
      summary: "A compact event summary.",
      details: "D".repeat(20_000),
    });
  }
}, 120_000);

afterAll(async () => {
  await web.close();
  await suite.close();
});

async function readJson(url: string) {
  const response = await web.app.request(url);
  expect(response.status, url).toBe(200);
  const text = await response.text();
  return {
    body: JSON.parse(text) as Record<string, unknown>,
    bytes: Buffer.byteLength(text, "utf8"),
  };
}

describe("read payload budgets", () => {
  it("keeps the overview shell bounded despite long backstories and many NPCs", async () => {
    const { body, bytes } = await readJson(`/api/campaigns/${slug}`);
    expect(bytes).toBeLessThan(OVERVIEW_BYTES);
    expect(JSON.stringify(body)).not.toContain("B".repeat(256));
  });

  it("pages 121 characters without losing or duplicating a row and within the page budget", async () => {
    const ids: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const query = new URLSearchParams({ limit: "25" });
      if (cursor) query.set("cursor", cursor);
      const { body, bytes } = await readJson(
        `/api/campaigns/${slug}/characters?${query.toString()}`,
      );
      expect(bytes).toBeLessThan(LIST_PAGE_BYTES);
      const items = body.items as { id: string }[];
      expect(items.length).toBeLessThanOrEqual(25);
      ids.push(...items.map((item) => item.id));
      cursor = (body.nextCursor as string | null) ?? null;
      pages += 1;
    } while (cursor && pages < 10);
    expect(pages).toBe(5);
    expect(new Set(ids).size).toBe(121);
  });

  it("bounds full world reads and previews long event details", async () => {
    const world = await readJson(`/api/campaigns/${slug}/world`);
    expect(world.bytes).toBeLessThan(24 * 1024);

    const events = await readJson(`/api/campaigns/${slug}/events?limit=25&includeTurns=true`);
    expect(events.bytes).toBeLessThan(PROSE_PAGE_BYTES);
    const serialized = JSON.stringify(events.body);
    expect(serialized).not.toContain("D".repeat(5_000));
    expect(serialized).toContain('"eventDetails"');
  });
});
