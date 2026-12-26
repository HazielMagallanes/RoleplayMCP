import {
  campaigns,
  characters,
  createCharacter,
  createFaction,
  createItem,
  createSkill,
  defineStats,
  factionMembers,
  factionRelations,
  factionReputation,
  eventFactions,
  eventParticipants,
  relationships,
  characterSkills,
  characterStats,
  inventory,
  recordEvent,
  setWorldSection,
  type Database,
} from "@roleplay/core";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { openSuiteDatabase, type SuiteDatabase } from "../support/database.js";
import { campaignWithPlayerFixture } from "../support/fixtures.js";

let suite: SuiteDatabase;

beforeAll(async () => {
  suite = await openSuiteDatabase();
});

afterAll(async () => {
  await suite.close();
});

beforeEach(async () => {
  await suite.reset();
});

interface Tenant {
  campaign: { id: string };
  character: { id: string };
  otherCharacter: { id: string };
  faction: { id: string };
  otherFaction: { id: string };
  item: { id: string };
  skill: { id: string };
  stat: { id: string };
  event: { id: string };
}

async function createTenant(db: Database, name: string): Promise<Tenant> {
  const { campaign, pc } = await campaignWithPlayerFixture(db, {
    campaign: { name },
    player: { name: `${name} hero` },
  });
  const otherCharacter = await createCharacter(db, {
    campaign: campaign.id,
    name: `${name} rival`,
    role: "npc",
  });
  const faction = await createFaction(db, { campaign: campaign.id, name: `${name} guild` });
  const otherFaction = await createFaction(db, {
    campaign: campaign.id,
    name: `${name} court`,
  });
  const item = await createItem(db, { campaign: campaign.id, name: `${name} token` });
  const skill = await createSkill(db, { campaign: campaign.id, name: `${name} step` });
  const [stat] = await defineStats(db, [
    {
      campaign: campaign.id,
      key: "hp",
      name: "Health",
      minValue: 0,
      maxValue: 20,
      defaultValue: 10,
    },
  ]);
  if (!stat) throw new Error("stat fixture was not created");
  const event = await recordEvent(db, {
    campaign: campaign.id,
    title: `${name} event`,
    summary: "A compact event.",
  });
  return {
    campaign,
    character: pc,
    otherCharacter,
    faction,
    otherFaction,
    item,
    skill,
    stat,
    event,
  };
}

async function expectConstraintFailure(operation: Promise<unknown>, expected: RegExp) {
  let failure: unknown;
  try {
    await operation;
  } catch (error) {
    failure = error;
  }
  expect(failure, "direct write unexpectedly succeeded").toBeDefined();
  const cause = failure instanceof Error ? failure.cause : undefined;
  expect(`${String(failure)} ${String(cause)}`).toMatch(expected);
}

describe("database campaign-scope invariants", () => {
  it.each([
    {
      label: "relationships",
      message: /cross-campaign character relationship/i,
      write: (db: Database, a: Tenant, b: Tenant) =>
        db.insert(relationships).values({
          campaignId: a.campaign.id,
          fromCharacterId: a.character.id,
          toCharacterId: b.character.id,
          kind: "ally",
        }),
    },
    {
      label: "faction relations",
      message: /cross-campaign faction relation/i,
      write: (db: Database, a: Tenant, b: Tenant) =>
        db.insert(factionRelations).values({
          campaignId: a.campaign.id,
          fromFactionId: a.faction.id,
          toFactionId: b.faction.id,
        }),
    },
    {
      label: "faction membership",
      message: /cross-campaign faction membership/i,
      write: (db: Database, a: Tenant, b: Tenant) =>
        db.insert(factionMembers).values({
          factionId: a.faction.id,
          characterId: b.character.id,
        }),
    },
    {
      label: "faction reputation",
      message: /cross-campaign faction reputation/i,
      write: (db: Database, a: Tenant, b: Tenant) =>
        db.insert(factionReputation).values({
          factionId: a.faction.id,
          characterId: b.character.id,
        }),
    },
    {
      label: "event participants",
      message: /cross-campaign event participant/i,
      write: (db: Database, a: Tenant, b: Tenant) =>
        db.insert(eventParticipants).values({
          eventId: a.event.id,
          characterId: b.character.id,
        }),
    },
    {
      label: "event factions",
      message: /cross-campaign event faction/i,
      write: (db: Database, a: Tenant, b: Tenant) =>
        db.insert(eventFactions).values({
          eventId: a.event.id,
          factionId: b.faction.id,
        }),
    },
    {
      label: "character skills",
      message: /cross-campaign character skill/i,
      write: (db: Database, a: Tenant, b: Tenant) =>
        db.insert(characterSkills).values({
          characterId: a.character.id,
          skillId: b.skill.id,
        }),
    },
    {
      label: "character stats",
      message: /cross-campaign character stat/i,
      write: (db: Database, a: Tenant, b: Tenant) =>
        db.insert(characterStats).values({
          characterId: a.character.id,
          statId: b.stat.id,
          value: 5n,
        }),
    },
    {
      label: "inventory entries",
      message: /cross-campaign inventory entry/i,
      write: (db: Database, a: Tenant, b: Tenant) =>
        db.insert(inventory).values({
          characterId: a.character.id,
          itemId: b.item.id,
        }),
    },
  ])("rejects cross-campaign $label written directly in SQL", async ({ message, write }) => {
    const a = await createTenant(suite.handle.db, "Alpha");
    const b = await createTenant(suite.handle.db, "Beta");
    await expectConstraintFailure(write(suite.handle.db, a, b), message);
  });

  it("re-checks campaign scope when a valid join row is moved", async () => {
    const a = await createTenant(suite.handle.db, "Alpha");
    const b = await createTenant(suite.handle.db, "Beta");
    const db = suite.handle.db;
    await db.insert(characterSkills).values({
      characterId: a.character.id,
      skillId: a.skill.id,
      mastery: 10,
    });

    await expectConstraintFailure(
      db
        .update(characterSkills)
        .set({ skillId: b.skill.id })
        .where(eq(characterSkills.characterId, a.character.id)),
      /cross-campaign character skill/i,
    );

    const rows = await db
      .select({ skillId: characterSkills.skillId })
      .from(characterSkills)
      .where(eq(characterSkills.characterId, a.character.id));
    expect(rows).toEqual([{ skillId: a.skill.id }]);
  });

  it("removes every campaign-owned row when a campaign is deleted", async () => {
    const db = suite.handle.db;
    const a = await createTenant(db, "Alpha");
    const b = await createTenant(db, "Beta");
    await db.insert(relationships).values({
      campaignId: a.campaign.id,
      fromCharacterId: a.character.id,
      toCharacterId: a.otherCharacter.id,
      kind: "ally",
    });
    await db.insert(factionRelations).values({
      campaignId: a.campaign.id,
      fromFactionId: a.faction.id,
      toFactionId: a.otherFaction.id,
      kind: "ally",
    });
    await db.insert(factionMembers).values({
      factionId: a.faction.id,
      characterId: a.character.id,
    });
    await db.insert(factionReputation).values({
      factionId: a.faction.id,
      characterId: a.character.id,
    });
    await db.insert(eventParticipants).values({
      eventId: a.event.id,
      characterId: a.character.id,
    });
    await db.insert(eventFactions).values({
      eventId: a.event.id,
      factionId: a.faction.id,
    });
    await db.insert(characterSkills).values({
      characterId: a.character.id,
      skillId: a.skill.id,
    });
    await db.insert(characterStats).values({
      characterId: a.character.id,
      statId: a.stat.id,
      value: 5n,
    });
    await db.insert(inventory).values({
      characterId: a.character.id,
      itemId: a.item.id,
    });
    await setWorldSection(db, {
      campaign: a.campaign.id,
      title: "Current situation",
      content: "A compact world section.",
    });

    await db.delete(campaigns).where(eq(campaigns.id, a.campaign.id));

    const remaining = await suite.handle.sql<{ table: string; count: string }[]>`
      select 'campaigns' as table, count(*)::text as count from campaigns where id = ${a.campaign.id}
      union all
      select 'characters', count(*)::text from characters where campaign_id = ${a.campaign.id}
      union all
      select 'factions', count(*)::text from factions where campaign_id = ${a.campaign.id}
      union all
      select 'items', count(*)::text from items where campaign_id = ${a.campaign.id}
      union all
      select 'skills', count(*)::text from skills where campaign_id = ${a.campaign.id}
      union all
      select 'stat_definitions', count(*)::text from stat_definitions where campaign_id = ${a.campaign.id}
      union all
      select 'events', count(*)::text from events where campaign_id = ${a.campaign.id}
      union all
      select 'relationships', count(*)::text from relationships where campaign_id = ${a.campaign.id}
      union all
      select 'faction_relations', count(*)::text from faction_relations where campaign_id = ${a.campaign.id}
      union all
      select 'world_sections', count(*)::text from world_sections where campaign_id = ${a.campaign.id}
      union all
      select 'faction_members', count(*)::text from faction_members
      union all
      select 'faction_reputation', count(*)::text from faction_reputation
      union all
      select 'event_participants', count(*)::text from event_participants
      union all
      select 'event_factions', count(*)::text from event_factions
      union all
      select 'character_skills', count(*)::text from character_skills
      union all
      select 'character_stats', count(*)::text from character_stats
      union all
      select 'inventory', count(*)::text from inventory
    `;
    expect(remaining.every((row) => row.count === "0")).toBe(true);

    const survivors = await suite.handle.db
      .select({ id: characters.id })
      .from(characters)
      .where(eq(characters.campaignId, b.campaign.id));
    expect(survivors.map((row) => row.id).sort()).toEqual(
      [b.character.id, b.otherCharacter.id].sort(),
    );
  });
});
