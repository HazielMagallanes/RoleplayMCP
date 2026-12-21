import {
  addInventory,
  adjustCharacterStats,
  adjustSkill,
  commitTurn,
  createCampaign,
  createCharacter,
  createFaction,
  createItem,
  createSkill,
  defineStats,
  getCampaignDetail,
  getCharacterById,
  listEvents,
  setFactionReputation,
  setRelationship,
  setWorldTime,
  type Database,
} from "@roleplay/core";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../support/database.js";

let suite: SuiteDatabase;

beforeAll(async () => {
  suite = await openSuiteDatabase();
});

afterAll(async () => {
  await suite.close();
});

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

async function invariantViolations(db: Database, campaignId: string): Promise<string[]> {
  const checks: [string, () => Promise<unknown>][] = [
    [
      "cross-campaign relationships",
      () =>
        db.execute(sql`select count(*) as violations from relationships r
        join characters f on f.id = r.from_character_id
        join characters t on t.id = r.to_character_id
        where r.campaign_id = ${campaignId} and (f.campaign_id <> r.campaign_id or t.campaign_id <> r.campaign_id)`),
    ],
    [
      "cross-campaign faction relations",
      () =>
        db.execute(sql`select count(*) as violations from faction_relations r
        join factions f on f.id = r.from_faction_id join factions t on t.id = r.to_faction_id
        where r.campaign_id = ${campaignId} and (f.campaign_id <> r.campaign_id or t.campaign_id <> r.campaign_id)`),
    ],
    [
      "cross-campaign factions",
      () =>
        db.execute(sql`select count(*) as violations from faction_members fm
        join factions f on f.id = fm.faction_id join characters c on c.id = fm.character_id
        where f.campaign_id = ${campaignId} and c.campaign_id <> f.campaign_id`),
    ],
    [
      "cross-campaign faction reputation",
      () =>
        db.execute(sql`select count(*) as violations from faction_reputation fr
        join factions f on f.id = fr.faction_id join characters c on c.id = fr.character_id
        where f.campaign_id = ${campaignId} and c.campaign_id <> f.campaign_id`),
    ],
    [
      "cross-campaign event participants",
      () =>
        db.execute(sql`select count(*) as violations from event_participants ep
        join events e on e.id = ep.event_id join characters c on c.id = ep.character_id
        where e.campaign_id = ${campaignId} and c.campaign_id <> e.campaign_id`),
    ],
    [
      "cross-campaign event factions",
      () =>
        db.execute(sql`select count(*) as violations from event_factions ef
        join events e on e.id = ef.event_id join factions f on f.id = ef.faction_id
        where e.campaign_id = ${campaignId} and f.campaign_id <> e.campaign_id`),
    ],
    [
      "cross-campaign character skills",
      () =>
        db.execute(sql`select count(*) as violations from character_skills cs
        join characters c on c.id = cs.character_id join skills s on s.id = cs.skill_id
        where c.campaign_id = ${campaignId} and s.campaign_id <> c.campaign_id`),
    ],
    [
      "cross-campaign character stats",
      () =>
        db.execute(sql`select count(*) as violations from character_stats cs
        join characters c on c.id = cs.character_id join stat_definitions d on d.id = cs.stat_id
        where c.campaign_id = ${campaignId} and d.campaign_id <> c.campaign_id`),
    ],
    [
      "cross-campaign inventory",
      () =>
        db.execute(sql`select count(*) as violations from inventory i
        join characters c on c.id = i.character_id join items it on it.id = i.item_id
        where c.campaign_id = ${campaignId} and it.campaign_id <> c.campaign_id`),
    ],
    [
      "stats outside definition bounds",
      () =>
        db.execute(sql`select count(*) as violations from character_stats cs
        join characters c on c.id = cs.character_id join stat_definitions d on d.id = cs.stat_id
        where c.campaign_id = ${campaignId} and (cs.value < d.min_value or cs.value > d.max_value
          or (cs.max_value is not null and (cs.max_value < cs.value or cs.max_value > d.max_value)))`),
    ],
    [
      "inventory outside bounds",
      () =>
        db.execute(sql`select count(*) as violations from inventory i join characters c on c.id = i.character_id
        where c.campaign_id = ${campaignId} and (i.quantity < 1 or i.quantity > 1000000)`),
    ],
    [
      "skill mastery outside bounds",
      () =>
        db.execute(sql`select count(*) as violations from character_skills cs join characters c on c.id = cs.character_id
        where c.campaign_id = ${campaignId} and (cs.mastery < 0 or cs.mastery > 100)`),
    ],
    [
      "relationships outside bounds or self-referential",
      () =>
        db.execute(sql`select count(*) as violations from relationships r
        join characters c on c.id = r.from_character_id join characters t on t.id = r.to_character_id
        where c.campaign_id = ${campaignId} and (r.affinity < -100 or r.affinity > 100 or r.trust < 0
          or r.trust > 100 or r.from_character_id = r.to_character_id or t.campaign_id <> c.campaign_id)`),
    ],
    [
      "faction reputation outside bounds",
      () =>
        db.execute(sql`select count(*) as violations from faction_reputation fr
        join factions f on f.id = fr.faction_id
        where f.campaign_id = ${campaignId} and (fr.standing < -100 or fr.standing > 100)`),
    ],
    [
      "faction influence outside bounds",
      () =>
        db.execute(sql`select count(*) as violations from factions
        where campaign_id = ${campaignId} and (influence < 0 or influence > 100)`),
    ],
  ];
  const failures: string[] = [];
  for (const [label, query] of checks) {
    const rows = (await query()) as unknown as { violations: string | number }[];
    if (Number(rows[0]?.violations ?? 0) > 0) failures.push(label);
  }
  return failures;
}

describe("randomized operation sequences", () => {
  it("preserve all database invariants across 30 deterministic mixed writes", async () => {
    const db = suite.handle.db;
    await suite.reset();
    const campaign = await createCampaign(db, { name: "Invariant Crown", worldYear: 10 });
    await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await createCharacter(db, { campaign: campaign.id, name: "Mira", role: "npc" });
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
    await createItem(db, { campaign: campaign.id, name: "Torch" });
    await createSkill(db, { campaign: campaign.id, name: "Stealth" });
    await createFaction(db, { campaign: campaign.id, name: "Harbor Guild", influence: 50 });
    await addInventory(db, {
      campaign: campaign.id,
      character: "Kael",
      item: "Torch",
      quantity: 2,
    });

    const foreignCampaign = await createCampaign(db, { name: "Foreign Crown" });
    await createCharacter(db, { campaign: foreignCampaign.id, name: "Other", role: "pc" });
    await createItem(db, { campaign: foreignCampaign.id, name: "Relic" });
    await addInventory(db, {
      campaign: foreignCampaign.id,
      character: "Other",
      item: "Relic",
      quantity: 4,
    });

    const random = seededRandom(0x5eedc0de);
    const integer = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
    const log: string[] = [];
    let expectedTurns = 0;

    for (let step = 0; step < 30; step += 1) {
      const operation = integer(0, 6);
      if (operation <= 2) {
        const changes = [
          { op: "stat" as const, character: "Kael", key: "hp", delta: integer(-8, 8) },
          {
            op: "inventory" as const,
            character: "Kael",
            item: "Torch",
            quantityDelta: integer(-2, 3),
          },
          {
            op: "skill" as const,
            character: "Kael",
            skill: "Stealth",
            delta: integer(-25, 25),
          },
          {
            op: "relationship" as const,
            from: "Kael",
            to: "Mira",
            kind: "ally",
            affinityDelta: integer(-30, 30),
            trustDelta: integer(-15, 15),
          },
          {
            op: "factionReputation" as const,
            faction: "Harbor Guild",
            character: "Kael",
            standingDelta: integer(-25, 25),
          },
          {
            op: "faction" as const,
            faction: "Harbor Guild",
            influenceDelta: integer(-10, 10),
          },
        ];
        const selected = changes.filter(() => random() < 0.45);
        const turnChanges = selected.length > 0 ? selected : [changes[0]!];
        log.push(`step ${step}: turn_commit ${turnChanges.map((change) => change.op).join(",")}`);
        await commitTurn(db, {
          campaign: campaign.id,
          clientTurnId: `fuzz-turn-${step}`,
          summary: `Randomized turn ${step}.`,
          participants: ["Kael"],
          factions: ["Harbor Guild"],
          changes: turnChanges,
        });
        expectedTurns += 1;
      } else if (operation === 3) {
        const delta = integer(-10, 10);
        log.push(`step ${step}: adjust hp by ${delta}`);
        await adjustCharacterStats(db, {
          campaign: campaign.id,
          character: "Kael",
          stats: [{ key: "hp", delta }],
        });
      } else if (operation === 4) {
        const delta = integer(-20, 20);
        log.push(`step ${step}: adjust skill by ${delta}`);
        await adjustSkill(db, {
          campaign: campaign.id,
          character: "Kael",
          skill: "Stealth",
          delta,
        });
      } else if (operation === 5) {
        const affinity = integer(-100, 100);
        const trust = integer(0, 100);
        log.push(`step ${step}: set relationship ${affinity}/${trust}`);
        await setRelationship(db, {
          campaign: campaign.id,
          from: "Kael",
          to: "Mira",
          kind: "ally",
          affinity,
          trust,
        });
      } else {
        const standing = integer(-100, 100);
        log.push(`step ${step}: set reputation ${standing}`);
        await setFactionReputation(db, {
          campaign: campaign.id,
          faction: "Harbor Guild",
          character: "Kael",
          standing,
        });
      }
      if (step % 5 === 0) {
        await commitTurn(db, {
          campaign: foreignCampaign.id,
          clientTurnId: `foreign-turn-${step}`,
          summary: `Foreign turn ${step}.`,
          participants: ["Other"],
          changes: [{ op: "inventory", character: "Other", item: "Relic", quantityDelta: 1 }],
        });
      }
      const violations = await invariantViolations(db, campaign.id);
      expect(violations, log.join("\n")).toEqual([]);
      expect(await invariantViolations(db, foreignCampaign.id), log.join("\n")).toEqual([]);
    }

    const events = await listEvents(db, {
      campaign: campaign.id,
      kind: "turn",
      includeTurns: true,
      limit: 200,
    });
    expect(expectedTurns).toBeGreaterThan(5);
    expect(events.items).toHaveLength(expectedTurns);
    const kael = await getCharacterById(db, campaign.id, "Kael");
    expect(kael.relationships.find((edge) => edge.kind === "ally")).toBeDefined();
    const detail = await getCampaignDetail(db, campaign.id);
    expect(detail.worldYear).toBe(10);

    const foreign = await getCharacterById(db, foreignCampaign.id, "Other");
    expect(foreign.inventory.find((entry) => entry.name === "Relic")?.quantity).toBe(10);

    // A separate deterministic clock operation keeps date changes in the mix.
    const dated = await setWorldTime(db, {
      campaign: campaign.id,
      worldDateLabel: "Frostfall 12",
      worldTimeOfDay: "night",
    });
    expect(dated).toMatchObject({ worldDateLabel: "Frostfall 12", worldTimeOfDay: "night" });
  }, 60_000);
});
