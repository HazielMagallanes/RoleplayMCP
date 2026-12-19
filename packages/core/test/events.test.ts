import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  commitTurn,
  createCampaign,
  createCharacter,
  createFaction,
  getEventsForCharacter,
  getEventsForCharacters,
  getLatestTurn,
  getRecentEvents,
  listEvents,
  recordEvent,
  updateEvent,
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

async function seed() {
  const db = testDb.handle.db;
  const campaign = await createCampaign(db, { name: "Timeline Crown" });
  const kael = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
  const mira = await createCharacter(db, { campaign: campaign.id, name: "Mira", role: "npc" });
  const guild = await createFaction(db, { campaign: campaign.id, name: "Harbor Guild" });
  return { db, campaign, kael, mira, guild };
}

describe("event recording and updates", () => {
  it("deduplicates concurrent retries with the same clientEventId", async () => {
    const { db, campaign, kael } = await seed();
    const input = {
      campaign: campaign.id,
      clientEventId: "event-retry-1",
      title: "A favor at the docks",
      summary: "Kael bails Mira out.",
      participants: ["Kael", "Kael"],
    };
    const [first, second] = await Promise.all([recordEvent(db, input), recordEvent(db, input)]);
    expect(first.id).toBe(second.id);
    expect(first.participants.map((participant) => participant.id)).toEqual([kael.id]);

    const page = await listEvents(db, { campaign: campaign.id });
    expect(page.items.map((event) => event.id)).toEqual([first.id]);
  });

  it("updates partial fields and clears nullable metadata without dropping participants", async () => {
    const { db, campaign, kael, guild } = await seed();
    const created = await recordEvent(db, {
      campaign: campaign.id,
      kind: "milestone",
      title: "Old title",
      summary: "Old summary.",
      details: "Long details.",
      worldYear: 10,
      worldDateLabel: "Old date",
      worldTimeOfDay: "dawn",
      location: "Old place",
      importance: 2,
      tags: ["old"],
      participants: ["Kael"],
      factions: ["Harbor Guild"],
    });

    const updated = await updateEvent(db, {
      campaign: campaign.id,
      event: created.id,
      title: "New title",
      summary: "New summary.",
      details: null,
      worldYear: null,
      worldDateLabel: null,
      worldTimeOfDay: null,
      location: null,
      importance: 5,
      tags: [],
    });
    expect(updated).toMatchObject({
      id: created.id,
      kind: "milestone",
      title: "New title",
      summary: "New summary.",
      details: null,
      worldYear: null,
      worldDateLabel: null,
      worldTimeOfDay: null,
      location: null,
      importance: 5,
      tags: [],
    });
    expect(updated.participants.map((participant) => participant.id)).toEqual([kael.id]);
    expect(updated.factions.map((faction) => faction.id)).toEqual([guild.id]);

    await expect(
      updateEvent(db, { campaign: campaign.id, event: created.id, tags: ["new"] }),
    ).resolves.toMatchObject({ title: "New title", tags: ["new"] });
  });

  it("does not update events that belong to another campaign or do not exist", async () => {
    const { db, campaign } = await seed();
    const foreign = await createCampaign(db, { name: "Foreign Crown" });
    const foreignEvent = await recordEvent(db, {
      campaign: foreign.id,
      title: "Foreign event",
      summary: "Owned elsewhere.",
    });
    await expect(
      updateEvent(db, { campaign: campaign.id, event: foreignEvent.id, title: "Changed" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      updateEvent(db, {
        campaign: campaign.id,
        event: "00000000-0000-4000-8000-000000000099",
        title: "Changed",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("event listing", () => {
  it("filters turns, kind, character, faction and text, with id-based fast paths", async () => {
    const { db, campaign, kael, mira, guild } = await seed();
    await recordEvent(db, {
      campaign: campaign.id,
      title: "Kael meets Mira",
      summary: "A quiet meeting in the harbor.",
      details: "They discussed the missing ledger.",
      participants: ["Kael", "Mira"],
      factions: ["Harbor Guild"],
      kind: "scene",
    });
    await recordEvent(db, {
      campaign: campaign.id,
      title: "Mira sails north",
      summary: "The captain leaves at dawn.",
      participants: ["Mira"],
      kind: "session",
    });
    await commitTurn(db, {
      campaign: campaign.id,
      clientTurnId: "turn-filter-1",
      summary: "Kael hides the ledger.",
      participants: ["Kael"],
      changes: [],
    });

    const visible = await listEvents(db, { campaign: campaign.id });
    expect(visible.items.map((event) => event.title)).not.toContain("Kael hides the ledger.");

    const turns = await listEvents(db, {
      campaign: campaign.id,
      includeTurns: true,
      kind: "turn",
    });
    expect(turns.items.map((event) => event.title)).toContain("Kael hides the ledger.");

    const byName = await listEvents(db, {
      campaign: campaign.id,
      character: "mira",
      includeTurns: true,
    });
    expect(byName.items).toHaveLength(2);

    const byId = await listEvents(db, {
      campaignId: campaign.id,
      characterId: kael.id,
      includeTurns: true,
    });
    expect(byId.items).toHaveLength(2);
    expect(byId.items.every((event) => event.participants.some((p) => p.id === kael.id))).toBe(
      true,
    );

    const factionByName = await listEvents(db, {
      campaign: campaign.id,
      faction: "harbor guild",
    });
    expect(factionByName.items.map((event) => event.title)).toEqual(["Kael meets Mira"]);
    const factionById = await listEvents(db, { campaignId: campaign.id, factionId: guild.id });
    expect(factionById.items.map((event) => event.title)).toEqual(["Kael meets Mira"]);

    const search = await listEvents(db, { campaign: campaign.id, q: "  LEDGER  " });
    expect(search.items.map((event) => event.title)).toEqual(["Kael meets Mira"]);
    const blankSearch = await listEvents(db, { campaign: campaign.id, q: "   " });
    expect(blankSearch.items).toHaveLength(2);
    expect(mira.id).toBeTruthy();
  });

  it("paginates the timeline with a stable cursor and rejects malformed cursors", async () => {
    const { db, campaign } = await seed();
    for (let index = 0; index < 3; index += 1) {
      await recordEvent(db, {
        campaign: campaign.id,
        title: `Event ${index}`,
        summary: "A timeline entry.",
      });
    }

    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await listEvents(db, {
        campaign: campaign.id,
        limit: 2,
        ...(cursor ? { cursor } : {}),
      });
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map((event) => event.id));
      cursor = page.nextCursor ?? undefined;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(2);
    expect(new Set(seen).size).toBe(3);

    await expect(
      listEvents(db, { campaign: campaign.id, cursor: "not-a-timestamp-cursor" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("previews long details by default and returns full details when requested", async () => {
    const { db, campaign } = await seed();
    const details = "D".repeat(5_000);
    await recordEvent(db, {
      campaign: campaign.id,
      title: "A long scene",
      summary: "Compact.",
      details,
    });

    const preview = await listEvents(db, { campaign: campaign.id });
    expect(preview.items[0]?.details?.length ?? 0).toBeLessThan(4_200);
    expect(preview.truncated).toEqual(["eventDetails"]);

    const full = await listEvents(db, { campaign: campaign.id, fullDetails: true });
    expect(full.items[0]?.details).toBe(details);
    expect(full.truncated).toBeUndefined();
  });
});

describe("recent events and per-character history", () => {
  it("returns recent non-turn events by default and the latest turn separately", async () => {
    const { db, campaign, kael, mira } = await seed();
    await recordEvent(db, {
      campaign: campaign.id,
      title: "Shared scene one",
      summary: "Kael and Mira meet.",
      participants: ["Kael", "Mira"],
      kind: "scene",
    });
    await recordEvent(db, {
      campaign: campaign.id,
      title: "Shared scene two",
      summary: "They meet again.",
      participants: ["Kael", "Mira"],
      kind: "milestone",
    });
    await commitTurn(db, {
      campaign: campaign.id,
      clientTurnId: "latest-turn-1",
      summary: "The latest turn.",
      participants: ["Kael"],
      changes: [],
    });

    expect((await getRecentEvents(db, campaign.id, 10)).map((event) => event.title)).not.toContain(
      "The latest turn.",
    );
    expect(
      (await getRecentEvents(db, campaign.id, 10, true)).some((event) => event.kind === "turn"),
    ).toBe(true);
    expect((await getLatestTurn(db, campaign.id))?.title).toBe("The latest turn.");
    expect(await getLatestTurn(db, "00000000-0000-4000-8000-000000000099")).toBeNull();

    const history = await getEventsForCharacters(db, campaign.id, [kael.id, mira.id], 1);
    expect(history.get(kael.id)?.map((event) => event.title)).toEqual(["Shared scene two"]);
    expect(history.get(mira.id)?.map((event) => event.title)).toEqual(["Shared scene two"]);
    expect([...(await getEventsForCharacters(db, campaign.id, []))]).toEqual([]);

    const kaelHistory = await getEventsForCharacter(db, campaign.id, kael.id, 10, true);
    expect(kaelHistory.map((event) => event.kind)).toContain("turn");
  });
});
