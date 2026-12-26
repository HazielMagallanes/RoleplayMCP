import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  addInventory,
  commitTurn,
  createCampaign,
  createCharacter,
  createFaction,
  createItem,
  createSkill,
  defineStats,
  events,
  getCampaignDetail,
  getCharacterById,
  getFactionById,
  listEvents,
  listWorldSections,
  setRelationship,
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
  const campaign = await createCampaign(db, {
    name: "Turn Crown",
    worldYear: 342,
    worldDateLabel: "First Frost",
  });
  const kael = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
  const mira = await createCharacter(db, { campaign: campaign.id, name: "Mira", role: "npc" });
  await createFaction(db, { campaign: campaign.id, name: "Harbor Guild", influence: 60 });
  const torch = await createItem(db, { campaign: campaign.id, name: "Torch" });
  await createItem(db, { campaign: campaign.id, name: "Rope" });
  await createSkill(db, { campaign: campaign.id, name: "Stealth" });
  await defineStats(db, [
    {
      campaign: campaign.id,
      key: "hp",
      name: "Health",
      minValue: 0,
      maxValue: 20,
      defaultValue: 10,
    },
  ]);
  await addInventory(db, {
    campaign: campaign.id,
    character: "Kael",
    item: "Torch",
    quantity: 2,
  });
  return { db, campaign, kael, mira, torch };
}

describe("commitTurn operations", () => {
  it("applies inventory removal, faction, status, reputation, world and time changes atomically", async () => {
    const { db, campaign, mira } = await seed();
    const result = await commitTurn(db, {
      campaign: campaign.id,
      clientTurnId: "everything-turn",
      summary: "Everything changes at once.",
      participants: ["Kael"],
      factions: ["Harbor Guild"],
      changes: [
        { op: "inventory", character: "Kael", item: "Torch", quantityDelta: -2 },
        { op: "inventory", character: "Kael", item: "Rope", quantity: 1, equipped: true },
        {
          op: "faction",
          faction: "Harbor Guild",
          influenceDelta: 5,
          status: "embattled",
          currentAgenda: "Find the missing ledger.",
        },
        {
          op: "factionReputation",
          faction: "Harbor Guild",
          character: "Kael",
          standingDelta: 5,
          title: "Ally",
        },
        {
          op: "characterStatus",
          character: "Mira",
          status: "missing",
          summary: "Vanished from the docks.",
        },
        {
          op: "worldSection",
          title: "Open threads",
          icon: "🕯️",
          content: "Find the missing ledger.",
        },
        { op: "time", worldYear: 343, worldDateLabel: "Long Night", worldTimeOfDay: "night" },
      ],
    });
    expect(result.applied).toBe(7);

    const kael = await getCharacterById(db, campaign.id, "Kael");
    expect(kael.inventory.map((entry) => entry.name)).toEqual(["Rope"]);
    expect(kael.inventory[0]).toMatchObject({ quantity: 1, equipped: true });

    const vanished = await getCharacterById(db, campaign.id, mira.id);
    expect(vanished).toMatchObject({ status: "missing", summary: "Vanished from the docks." });

    const faction = await getFactionById(db, campaign.id, "Harbor Guild");
    expect(faction).toMatchObject({
      influence: 65,
      status: "embattled",
      currentAgenda: "Find the missing ledger.",
    });
    expect(faction.reputations[0]).toMatchObject({ standing: 5, title: "Ally" });

    const detail = await getCampaignDetail(db, campaign.id);
    expect(detail).toMatchObject({
      worldYear: 343,
      worldDateLabel: "Long Night",
      worldTimeOfDay: "night",
    });

    const sections = await listWorldSections(db, campaign.id);
    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({
      title: "Open threads",
      icon: "🕯️",
      content: "Find the missing ledger.",
    });

    const turns = await listEvents(db, {
      campaign: campaign.id,
      kind: "turn",
      includeTurns: true,
    });
    expect(turns.items).toHaveLength(1);
    expect(turns.items[0]).toMatchObject({
      id: result.eventId,
      summary: "Everything changes at once.",
    });
    expect(turns.items[0]?.participants.map((participant) => participant.name)).toEqual(["Kael"]);
    expect(turns.items[0]?.factions.map((entry) => entry.name)).toEqual(["Harbor Guild"]);
  });

  it("upserts an existing world section by key without discarding omitted icon", async () => {
    const { db, campaign } = await seed();
    await commitTurn(db, {
      campaign: campaign.id,
      clientTurnId: "world-create",
      summary: "Open threads appear.",
      changes: [
        { op: "worldSection", title: "Open threads", icon: "🕯️", content: "Original content." },
      ],
    });
    await commitTurn(db, {
      campaign: campaign.id,
      clientTurnId: "world-update",
      summary: "Open threads change.",
      changes: [{ op: "worldSection", title: "Open threads", content: "Updated content." }],
    });
    const sections = await listWorldSections(db, campaign.id);
    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({ icon: "🕯️", content: "Updated content." });
  });

  it("rejects a self-relationship without recording a turn", async () => {
    const { db, campaign } = await seed();
    await expect(
      commitTurn(db, {
        campaign: campaign.id,
        clientTurnId: "self-relationship",
        summary: "Kael befriends himself.",
        changes: [{ op: "relationship", from: "Kael", to: "Kael", kind: "ally", affinity: 10 }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const turns = await listEvents(db, { campaign: campaign.id, kind: "turn", includeTurns: true });
    expect(turns.items).toEqual([]);
  });

  it("requires a kind when a pair already has multiple relationship kinds", async () => {
    const { db, campaign } = await seed();
    await setRelationship(db, {
      campaign: campaign.id,
      from: "Kael",
      to: "Mira",
      kind: "ally",
      affinity: 10,
    });
    await setRelationship(db, {
      campaign: campaign.id,
      from: "Kael",
      to: "Mira",
      kind: "rival",
      affinity: 20,
    });
    await expect(
      commitTurn(db, {
        campaign: campaign.id,
        clientTurnId: "ambiguous-relationship",
        summary: "Unqualified relationship change.",
        changes: [{ op: "relationship", from: "Kael", to: "Mira", affinityDelta: 5 }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await commitTurn(db, {
      campaign: campaign.id,
      clientTurnId: "qualified-relationship",
      summary: "The alliance deepens.",
      changes: [{ op: "relationship", from: "Kael", to: "Mira", kind: "ally", affinityDelta: 5 }],
    });
    const kael = await getCharacterById(db, campaign.id, "Kael");
    const ally = kael.relationships.find((edge) => edge.kind === "ally");
    const rival = kael.relationships.find((edge) => edge.kind === "rival");
    expect(ally?.affinity).toBe(15);
    expect(rival?.affinity).toBe(20);
  });

  it("deduplicates concurrent turns with the same clientTurnId after the write lock", async () => {
    const { db, campaign, torch } = await seed();
    expect(torch.name).toBe("Torch");
    const input: Parameters<typeof commitTurn>[1] = {
      campaign: campaign.id,
      clientTurnId: "concurrent-turn",
      summary: "Kael takes a hit.",
      changes: [{ op: "stat", character: "Kael", key: "hp", delta: -1 }],
    };
    const results = await Promise.all([commitTurn(db, input), commitTurn(db, input)]);
    expect(results[0]?.eventId).toBe(results[1]?.eventId);
    expect(results.some((result) => result.deduplicated)).toBe(true);
    const turns = await listEvents(db, { campaign: campaign.id, kind: "turn", includeTurns: true });
    expect(turns.items).toHaveLength(1);
    const kael = await getCharacterById(db, campaign.id, "Kael");
    expect(kael.stats.find((stat) => stat.key === "hp")?.value).toBe("9");
  });
});

describe("commitTurn edge branches", () => {
  it("covers cache reuse, inventory updates, max stats and notes branches", async () => {
    const { db, campaign } = await seed();
    const result = await commitTurn(db, {
      campaign: campaign.id,
      clientTurnId: "turn-mutations",
      summary: "Many small mutations.",
      changes: [
        { op: "stat", character: "Kael", key: "hp", value: 5, maxValue: 15, notes: "Wounded" },
        {
          op: "inventory",
          character: "Kael",
          item: "Torch",
          quantity: 5,
          equipped: true,
          notes: "Kept",
        },
        { op: "inventory", character: "Kael", item: "Torch", quantity: 6 },
        { op: "inventory", character: "Kael", item: "Rope", quantity: 0 },
        { op: "skill", character: "Kael", skill: "Stealth", delta: 10, notes: "Trained" },
        { op: "skill", character: "Kael", skill: "Stealth", mastery: 40 },
      ],
    });
    expect(result.applied).toBe(6);
    const kael = await getCharacterById(db, campaign.id, "Kael");
    expect(kael.stats.find((stat) => stat.key === "hp")).toMatchObject({
      value: "5",
      maxValue: "15",
    });
    expect(kael.inventory.find((entry) => entry.name === "Torch")?.quantity).toBe(6);
    expect(kael.skills.find((entry) => entry.name === "Stealth")?.mastery).toBe(40);
  });

  it("covers relationship, reputation, faction, status and time variants", async () => {
    const { db, campaign } = await seed();
    const result = await commitTurn(db, {
      campaign: campaign.id,
      clientTurnId: "turn-variants",
      summary: "Varied changes.",
      changes: [
        { op: "relationship", from: "Kael", to: "Mira", kind: "ally", notes: "New bond" },
        { op: "relationship", from: "Kael", to: "Mira", kind: "ally", affinity: 15 },
        { op: "factionReputation", faction: "Harbor Guild", character: "Kael", title: "Friend" },
        { op: "factionReputation", faction: "Harbor Guild", character: "Kael", standing: 10 },
        { op: "factionReputation", faction: "Harbor Guild", character: "Kael", notes: "Watched" },
        { op: "faction", faction: "Harbor Guild", status: "hidden" },
        { op: "faction", faction: "Harbor Guild", influence: 30 },
        { op: "characterStatus", character: "Kael", status: "alive" },
        { op: "characterStatus", character: "Mira", summary: "Still here" },
        { op: "time", worldYear: 344 },
        { op: "time", worldDateLabel: "Thaw" },
      ],
    });
    expect(result.applied).toBe(11);
    const faction = await getFactionById(db, campaign.id, "Harbor Guild");
    expect(faction.influence).toBe(30);
    expect(faction.status).toBe("hidden");
    expect(faction.reputations[0]).toMatchObject({
      standing: 10,
      title: "Friend",
      notes: "Watched",
    });
    const detail = await getCampaignDetail(db, campaign.id);
    expect(detail).toMatchObject({ worldYear: 344, worldDateLabel: "Thaw" });
    const mira = await getCharacterById(db, campaign.id, "Mira");
    expect(mira.summary).toBe("Still here");
    const kael = await getCharacterById(db, campaign.id, "Kael");
    expect(kael.relationships[0]).toMatchObject({ kind: "ally", affinity: 15 });
  });

  it("rejects a world section with an unusable key", async () => {
    const { db, campaign } = await seed();
    await expect(
      commitTurn(db, {
        campaign: campaign.id,
        clientTurnId: "turn-bad-world",
        summary: "Bad world key.",
        changes: [{ op: "worldSection", title: "!!!", content: "No key" }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("returns deduplicated results for legacy events without changes arrays", async () => {
    const { db, campaign } = await seed();
    await db.insert(events).values({
      campaignId: campaign.id,
      kind: "turn",
      title: "Legacy turn",
      summary: "Legacy summary",
      changes: null,
      idempotencyKey: "client:legacy",
    });
    const result = await commitTurn(db, {
      campaign: campaign.id,
      clientTurnId: "legacy",
      summary: "Legacy summary",
    });
    expect(result).toMatchObject({ summary: "Legacy summary", applied: 0, deduplicated: true });
  });

  it("propagates unique insertion failures without an existing turn", async () => {
    const { db, campaign } = await seed();
    const sql = testDb.handle.sql;
    await sql.unsafe(`
      create or replace function test_fail_turn_insert() returns trigger as $$
      begin
        if NEW.idempotency_key = 'client:turn-fail' then
          raise exception 'simulated turn unique failure' using errcode = '23505';
        end if;
        return NEW;
      end;
      $$ language plpgsql;
    `);
    await sql.unsafe(
      "create trigger test_fail_turn_trigger before insert on events for each row execute function test_fail_turn_insert()",
    );
    try {
      const failed = await commitTurn(db, {
        campaign: campaign.id,
        clientTurnId: "turn-fail",
        summary: "Failing turn.",
      }).catch((caught: unknown) => caught);
      expect(
        (failed as { cause?: { message?: string } }).cause?.message ?? String(failed),
      ).toContain("simulated turn unique failure");
    } finally {
      await sql.unsafe("drop trigger if exists test_fail_turn_trigger on events");
      await sql.unsafe("drop function if exists test_fail_turn_insert()");
    }
  });

  it("defaults an unspecified new relationship kind to acquaintance", async () => {
    const { db, campaign, kael } = await seed();
    const nora = await createCharacter(db, { campaign: campaign.id, name: "Nora", role: "npc" });
    await commitTurn(db, {
      campaign: campaign.id,
      clientTurnId: "turn-acquaintance",
      summary: "A new acquaintance is made.",
      changes: [{ op: "relationship", from: kael.name, to: nora.name, affinityDelta: 5 }],
    });
    const sheet = await getCharacterById(db, campaign.id, kael.id);
    expect(sheet.relationships.find((edge) => edge.toName === "Nora")).toMatchObject({
      kind: "acquaintance",
      affinity: 5,
    });
  });
});
