import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_THEME } from "@roleplay/contracts";
import {
  addInventory,
  adjustCharacterStats,
  adjustSkill,
  assignSkill,
  campaigns,
  characters,
  commitTurn,
  createCampaign,
  createCharacter,
  createFaction,
  createItem,
  createSkill,
  defineStats,
  events,
  factions,
  factionRelations,
  getCharacterById,
  getCharacterDetailsByIds,
  getCharacterInventory,
  getFactionById,
  getCharacterSkills,
  getEventsForCharacter,
  getEventsForCharacters,
  getItemViews,
  getLatestTurn,
  getRecentEvents,
  getSkillViews,
  items,
  listCharacters,
  listEvents,
  listFactionPage,
  listItemPage,
  listKeyNpcs,
  listRelationships,
  listSkillPage,
  media,
  recordEvent,
  removeInventory,
  resolveCharacter,
  resolveCharacterRecord,
  resolveCharacters,
  resolveFaction,
  resolveFactionRecord,
  resolveFactions,
  resolveItem,
  resolveSkill,
  setCharacterStats,
  setFactionMember,
  setFactionRelation,
  setFactionReputation,
  setRelationship,
  setWorldSection,
  skills,
  updateCampaign,
  updateCharacter,
  updateEvent,
  updateFaction,
  updateItem,
  updateSkill,
} from "@roleplay/core";
import {
  openSecondConnection,
  openSuiteDatabase,
  type SuiteDatabase,
} from "../../support/database.js";

let suite: SuiteDatabase;
let mediaDir: string;

beforeAll(async () => {
  suite = await openSuiteDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-coverage-edges-"));
}, 120_000);

afterAll(async () => {
  await suite.close();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await suite.reset();
}, 30_000);

async function campaign(name = "Edge Crown") {
  return createCampaign(suite.handle.db, { name });
}

describe("resolver edge coverage", () => {
  it("resolves UUID-like names, duplicate aliases and ambiguity records", async () => {
    const db = suite.handle.db;
    const base = await campaign();
    const uuidName = randomUUID();
    const kael = await createCharacter(db, {
      campaign: base.id,
      name: "Kael",
      role: "pc",
      aliases: ["Kael"],
    });
    const uuidChar = await createCharacter(db, {
      campaign: base.id,
      name: uuidName,
      role: "npc",
    });
    expect((await resolveCharacters(db, base.id, ["kael"])).map((row) => row.id)).toEqual([
      kael.id,
    ]);
    expect((await resolveCharacters(db, base.id, [kael.id])).map((row) => row.id)).toEqual([
      kael.id,
    ]);
    expect(
      (await resolveCharacters(db, base.id, [uuidChar.id, uuidName])).map((row) => row.id),
    ).toEqual([uuidChar.id, uuidChar.id]);

    const uuidFaction = randomUUID();
    const guild = await createFaction(db, { campaign: base.id, name: "Guild" });
    const namedFaction = await createFaction(db, { campaign: base.id, name: uuidFaction });
    expect((await resolveFactions(db, base.id, [guild.id])).map((row) => row.id)).toEqual([
      guild.id,
    ]);
    expect((await resolveFactions(db, base.id, ["guild"])).map((row) => row.id)).toEqual([
      guild.id,
    ]);
    expect(
      (await resolveFactions(db, base.id, [namedFaction.id, uuidFaction])).map((row) => row.id),
    ).toEqual([namedFaction.id, namedFaction.id]);
    expect((await resolveFactionRecord(db, base.id, uuidFaction)).id).toBe(namedFaction.id);

    const uuidSkill = randomUUID();
    const skill = await createSkill(db, { campaign: base.id, name: uuidSkill });
    expect((await resolveSkill(db, base.id, uuidSkill)).id).toBe(skill.id);
    const uuidItem = randomUUID();
    const item = await createItem(db, { campaign: base.id, name: uuidItem });
    expect((await resolveItem(db, base.id, uuidItem)).id).toBe(item.id);

    await createCharacter(db, { campaign: base.id, name: "Twin", role: "npc" });
    await createCharacter(db, { campaign: base.id, name: "Twin", role: "npc" });
    await expect(resolveCharacterRecord(db, base.id, "Twin")).rejects.toMatchObject({
      code: "AMBIGUOUS",
    });
    expect((await resolveCharacter(db, base.id, kael.id)).id).toBe(kael.id);
    expect((await resolveFaction(db, base.id, guild.id)).id).toBe(guild.id);
  });
});

describe("campaign edge coverage", () => {
  it("updates worldYear and reports slug exhaustion", async () => {
    const db = suite.handle.db;
    const existing = await campaign("World Year Crown");
    const updated = await updateCampaign(db, { campaign: existing.id, worldYear: 77 });
    expect(updated.worldYear).toBe(77);

    await db.insert(campaigns).values(
      Array.from({ length: 999 }, (_, index) => ({
        name: `Clash ${index}`,
        slug: index === 0 ? "clash-crown" : `clash-crown-${index + 1}`,
        theme: DEFAULT_THEME,
      })),
    );
    await expect(createCampaign(db, { name: "Clash Crown" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  }, 60_000);

  it("retries unique insert failures and propagates other database errors", async () => {
    const db = suite.handle.db;
    const sql = suite.handle.sql;
    await sql.unsafe(`
      create or replace function test_fail_campaign_insert() returns trigger as $$
      begin
        if NEW.name = 'Fail Unique' then
          raise exception 'simulated campaign unique' using errcode = '23505';
        end if;
        if NEW.name = 'Fail Other' then
          raise exception 'simulated campaign other' using errcode = 'P0001';
        end if;
        return NEW;
      end;
      $$ language plpgsql;
    `);
    await sql.unsafe(
      "create trigger test_fail_campaign_trigger before insert on campaigns for each row execute function test_fail_campaign_insert()",
    );
    try {
      await expect(createCampaign(db, { name: "Fail Unique" })).rejects.toMatchObject({
        code: "CONFLICT",
      });
      const otherError = await createCampaign(db, { name: "Fail Other" }).catch(
        (caught: unknown) => caught,
      );
      expect(
        (otherError as { cause?: { message?: string } }).cause?.message ?? String(otherError),
      ).toContain("simulated campaign other");
    } finally {
      await sql.unsafe("drop trigger if exists test_fail_campaign_trigger on campaigns");
      await sql.unsafe("drop function if exists test_fail_campaign_insert()");
    }
  });
});

describe("world section edge coverage", () => {
  it("rejects missing ids, unusable keys and non-unique update errors", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const section = await setWorldSection(db, {
      campaign: campaignRow.id,
      title: "First Section",
      content: "One",
      icon: "🌍",
      sortOrder: 4,
    });
    await expect(
      setWorldSection(db, {
        campaign: campaignRow.id,
        id: randomUUID(),
        title: "Missing",
        content: "None",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      setWorldSection(db, {
        campaign: campaignRow.id,
        id: section.id,
        key: "!!!",
        title: "Renamed",
        content: "Two",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      setWorldSection(db, { campaign: campaignRow.id, title: "!!!", content: "Bad key" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const changed = await setWorldSection(db, {
      campaign: campaignRow.id,
      id: section.id,
      key: "new-key",
      title: "Renamed",
      content: "Two",
      icon: "🔥",
      sortOrder: 9,
    });
    expect(changed).toMatchObject({ key: "new-key", icon: "🔥", sortOrder: 9 });

    const sql = suite.handle.sql;
    await sql.unsafe(`
      create or replace function test_fail_world_update() returns trigger as $$
      begin
        if NEW.title = 'Explode' then
          raise exception 'simulated world failure' using errcode = 'P0001';
        end if;
        return NEW;
      end;
      $$ language plpgsql;
    `);
    await sql.unsafe(
      "create trigger test_fail_world_trigger before update on world_sections for each row execute function test_fail_world_update()",
    );
    try {
      const worldError = await setWorldSection(db, {
        campaign: campaignRow.id,
        id: section.id,
        title: "Explode",
        content: "Boom",
      }).catch((caught: unknown) => caught);
      expect(
        (worldError as { cause?: { message?: string } }).cause?.message ?? String(worldError),
      ).toContain("simulated world failure");
    } finally {
      await sql.unsafe("drop trigger if exists test_fail_world_trigger on world_sections");
      await sql.unsafe("drop function if exists test_fail_world_update()");
    }
  });
});

describe("relationship edge coverage", () => {
  it("rejects self-relations and filters by each direction", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const kael = await createCharacter(db, { campaign: campaignRow.id, name: "Kael", role: "pc" });
    const mira = await createCharacter(db, { campaign: campaignRow.id, name: "Mira", role: "npc" });
    const bram = await createCharacter(db, { campaign: campaignRow.id, name: "Bram", role: "npc" });
    await expect(
      setRelationship(db, { campaign: campaignRow.id, from: kael.name, to: kael.name }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await setRelationship(db, { campaign: campaignRow.id, from: kael.name, to: mira.name });
    await setRelationship(db, { campaign: campaignRow.id, from: kael.name, to: bram.name });
    await setRelationship(db, { campaign: campaignRow.id, from: mira.name, to: bram.name });

    const from = await listRelationships(db, {
      campaignId: campaignRow.id,
      characterId: kael.id,
      direction: "from",
    });
    expect(from.items).toHaveLength(2);
    const to = await listRelationships(db, {
      campaignId: campaignRow.id,
      characterId: bram.id,
      direction: "to",
    });
    expect(to.items).toHaveLength(2);
    const both = await listRelationships(db, {
      campaignId: campaignRow.id,
      characterId: mira.id,
      direction: "both",
    });
    expect(both.items).toHaveLength(2);
    const byName = await listRelationships(db, { campaignId: campaignRow.id, character: "Mira" });
    expect(byName.items.length).toBeGreaterThan(0);
  });
});

describe("stat edge coverage", () => {
  it("validates batches, ranges and missing definitions while applying defaults", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const pc = await createCharacter(db, {
      campaign: campaignRow.id,
      name: "Kael",
      role: "pc",
    });
    await expect(defineStats(db, [])).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      defineStats(db, [
        { campaign: campaignRow.id, key: "bad", name: "Bad", minValue: 5, maxValue: 1 },
      ]),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      defineStats(db, [
        {
          campaign: campaignRow.id,
          key: "baddefault",
          name: "Bad Default",
          minValue: 0,
          maxValue: 10,
          defaultValue: 20,
        },
      ]),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      setCharacterStats(db, {
        campaign: campaignRow.id,
        character: pc.name,
        stats: [{ key: "missing", value: 5 }],
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const defined = await defineStats(db, [
      { campaign: campaignRow.id, key: "mana", name: "Mana" },
      {
        campaign: campaignRow.id,
        key: "rage",
        name: "Rage",
        minValue: 1,
        maxValue: 10,
        defaultValue: 5,
        sortOrder: 2,
      },
    ]);
    expect(defined[0]).toMatchObject({ minValue: "0", maxValue: "100", defaultValue: "0" });
    const adjusted = await adjustCharacterStats(db, {
      campaign: campaignRow.id,
      character: pc.name,
      stats: [{ key: "rage", delta: 2 }],
    });
    expect(adjusted.find((stat) => stat.key === "rage")?.value).toBe("7");
    await expect(
      setCharacterStats(db, {
        campaign: campaignRow.id,
        character: pc.name,
        stats: [{ key: "ghost", value: 1 }],
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const noted = await setCharacterStats(db, {
      campaign: campaignRow.id,
      character: pc.name,
      stats: [{ key: "rage", value: 8, notes: "Charged" }],
    });
    expect(noted.find((stat) => stat.key === "rage")?.value).toBe("8");
  });
});

describe("skill and item edge coverage", () => {
  it("updates skill fields, lists holders and paginates skill pages", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const pc = await createCharacter(db, { campaign: campaignRow.id, name: "Kael", role: "pc" });
    const skill = await createSkill(db, {
      campaign: campaignRow.id,
      name: "Shadowstep",
      description: "Move unseen.",
      category: "Stealth",
    });
    const full = await updateSkill(db, {
      campaign: campaignRow.id,
      skill: skill.id,
      name: "Silent Step",
      description: "A longer description.",
      category: "Movement",
      icon: "🌒",
    });
    expect(full).toMatchObject({ name: "Silent Step", icon: "🌒", category: "Movement" });
    const partial = await updateSkill(db, {
      campaign: campaignRow.id,
      skill: skill.id,
      description: null,
    });
    expect(partial.description).toBeNull();
    expect(await getSkillViews(db, campaignRow.id, [])).toEqual([]);
    expect(await getSkillViews(db, "00000000-0000-4000-8000-000000000000")).toEqual([]);

    await assignSkill(db, {
      campaign: campaignRow.id,
      character: pc.name,
      skill: skill.id,
      mastery: 60,
      rank: "Expert",
      notes: "Practiced.",
    });
    const adjusted = await adjustSkill(db, {
      campaign: campaignRow.id,
      character: pc.name,
      skill: skill.id,
      delta: 5,
    });
    expect(adjusted).toMatchObject({ mastery: 65, rank: "Adept" });
    const assignedAll = await assignSkill(db, {
      campaign: campaignRow.id,
      character: pc.name,
      skill: skill.id,
      mastery: 60,
    });
    expect(assignedAll.rank).toBe("Adept");

    const [mediaRow] = await db
      .insert(media)
      .values({
        sha256: "e".repeat(64),
        storageKey: "icon/ee/skill-preview",
        kind: "icon",
        origin: "generated",
        mimeType: "image/webp",
        width: 10,
        height: 10,
        byteSize: 100,
        variants: {},
      })
      .returning({ id: media.id });
    await db
      .update(skills)
      .set({ imageId: mediaRow!.id, description: "x".repeat(200) })
      .where(eq(skills.id, skill.id));
    const views = await getSkillViews(db, campaignRow.id, [skill.id], 200, { maxTextChars: 20 });
    expect(views[0]?.imageAttribution).not.toBeNull();
    expect(views[0]?.description?.length).toBeLessThan(200);
    expect(views[0]?.holders).toHaveLength(1);
    expect(await getCharacterSkills(db, pc.id)).toHaveLength(1);

    await createSkill(db, { campaign: campaignRow.id, name: "Arcana" });
    const first = await listSkillPage(db, campaignRow.id, undefined, 1);
    expect(first.nextCursor).toBeTruthy();
    const second = await listSkillPage(db, campaignRow.id, undefined, 1, first.nextCursor!);
    expect(second.items[0]?.id).toBe(skill.id);
    await expect(listSkillPage(db, campaignRow.id, undefined, 1, "bad")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    expect((await getCharacterById(db, campaignRow.id, pc.name)).skills).toHaveLength(1);
  });

  it("tracks inventory holders, item metadata and filtered item pages", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const pc = await createCharacter(db, { campaign: campaignRow.id, name: "Kael", role: "pc" });
    const item = await createItem(db, {
      campaign: campaignRow.id,
      name: "Guild Token",
      description: "Lead coin.",
      lore: "Old lore.",
      type: "trinket",
      rarity: "uncommon",
      modifiers: { charm: 2 },
    });
    const updated = await updateItem(db, {
      campaign: campaignRow.id,
      item: item.id,
      name: "Gold Token",
      description: null,
      type: "trinket",
      rarity: "rare",
      icon: "🥇",
      modifiers: { charm: 3 },
      lore: null,
    });
    expect(updated).toMatchObject({ name: "Gold Token", rarity: "rare", description: null });
    const partialItem = await updateItem(db, {
      campaign: campaignRow.id,
      item: item.id,
      lore: "Updated lore",
      icon: "🪙",
    });
    expect(partialItem).toMatchObject({ name: "Gold Token", rarity: "rare", lore: "Updated lore" });
    expect(await getItemViews(db, campaignRow.id, [])).toEqual([]);
    expect(await getItemViews(db, "00000000-0000-4000-8000-000000000000")).toEqual([]);
    await expect(getCharacterInventory(db, pc.id)).resolves.toEqual([]);

    await addInventory(db, {
      campaign: campaignRow.id,
      character: pc.name,
      item: item.id,
      quantity: 2,
      equipped: true,
      notes: "Carried.",
    });
    await addInventory(db, {
      campaign: campaignRow.id,
      character: pc.name,
      item: item.id,
      quantity: 1,
    });
    const holdings = await getCharacterInventory(db, pc.id);
    expect(holdings[0]).toMatchObject({ quantity: 3, equipped: true, notes: "Carried." });

    const [mediaRow] = await db
      .insert(media)
      .values({
        sha256: "d".repeat(64),
        storageKey: "icon/dd/item-preview",
        kind: "icon",
        origin: "generated",
        mimeType: "image/webp",
        width: 10,
        height: 10,
        byteSize: 100,
        variants: {},
      })
      .returning({ id: media.id });
    await db
      .update(items)
      .set({ imageId: mediaRow!.id, description: "y".repeat(200), lore: "z".repeat(200) })
      .where(eq(items.id, item.id));
    const views = await getItemViews(db, campaignRow.id, [item.id], { maxTextChars: 20 });
    expect(views[0]?.imageAttribution).not.toBeNull();
    expect(views[0]?.description?.length).toBeLessThan(200);
    expect(views[0]?.lore?.length).toBeLessThan(200);
    expect(views[0]?.holders).toHaveLength(1);

    const found = await listItemPage(db, {
      campaign: campaignRow.id,
      q: "nomatch",
      type: "trinket",
      rarity: "rare",
      limit: 10,
    });
    expect(found.items).toHaveLength(0);
    const filtered = await listItemPage(db, {
      campaign: campaignRow.id,
      q: "token",
      type: "trinket",
      rarity: "rare",
      limit: 1,
    });
    expect(filtered.items).toHaveLength(1);
    expect(filtered.nextCursor).toBeNull();
    const second = await createItem(db, { campaign: campaignRow.id, name: "Rope" });
    const page1 = await listItemPage(db, { campaign: campaignRow.id, limit: 1 });
    expect(page1.nextCursor).toBeTruthy();
    const page2 = await listItemPage(db, {
      campaign: campaignRow.id,
      limit: 1,
      cursor: page1.nextCursor!,
    });
    expect(page2.items[0]?.id).toBe(second.id);
    await expect(
      listItemPage(db, { campaign: campaignRow.id, cursor: "bad-cursor" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await removeInventory(db, {
      campaign: campaignRow.id,
      character: pc.name,
      item: item.id,
      quantity: 1,
    });
    expect((await getCharacterInventory(db, pc.id))[0]?.quantity).toBe(2);
    await expect(
      removeInventory(db, {
        campaign: campaignRow.id,
        character: pc.name,
        item: item.id,
        quantity: 5,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await removeInventory(db, { campaign: campaignRow.id, character: pc.name, item: item.id });
    expect(await getCharacterInventory(db, pc.id)).toEqual([]);
    await expect(
      removeInventory(db, { campaign: campaignRow.id, character: pc.name, item: item.id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const maxed = 1_000_000;
    await suite.handle.sql.unsafe(
      `insert into inventory (id, character_id, item_id, quantity) values (gen_random_uuid(), '${pc.id}', '${item.id}', ${maxed})`,
    );
    await expect(
      addInventory(db, {
        campaign: campaignRow.id,
        character: pc.name,
        item: item.id,
        quantity: 1,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("event edge coverage", () => {
  it("handles idempotent replay, concurrent unique races, updates and queries", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const kael = await createCharacter(db, { campaign: campaignRow.id, name: "Kael", role: "pc" });
    const mira = await createCharacter(db, { campaign: campaignRow.id, name: "Mira", role: "npc" });
    await createFaction(db, { campaign: campaignRow.id, name: "Guild" });

    const first = await recordEvent(db, {
      campaign: campaignRow.id,
      clientEventId: "replay",
      title: "Original event",
      summary: "First summary.",
      details: "x".repeat(5_000),
      participants: ["Kael"],
      factions: ["Guild"],
      worldYear: 10,
      worldDateLabel: "Frost",
      location: "Docks",
      importance: 4,
      tags: ["tag"],
    });
    const replay = await recordEvent(db, {
      campaign: campaignRow.id,
      clientEventId: "replay",
      title: "Ignored event",
      summary: "Ignored.",
    });
    expect(replay.id).toBe(first.id);
    expect(replay.title).toBe("Original event");

    const second = openSecondConnection(suite.connectionString);
    const sql = suite.handle.sql;
    await sql.unsafe(`
      create or replace function test_event_fail() returns trigger as $$
      begin
        if NEW.idempotency_key = 'client-event:fail' then
          raise exception 'simulated event unique failure' using errcode = '23505';
        end if;
        if NEW.idempotency_key = 'client-event:other' then
          raise exception 'simulated event other failure' using errcode = 'P0001';
        end if;
        return NEW;
      end;
      $$ language plpgsql;
    `);
    await sql.unsafe(
      "create trigger test_event_fail_trigger before insert on events for each row execute function test_event_fail()",
    );
    try {
      let releaseTransaction: (() => void) | undefined;
      let insertedResolver: (() => void) | undefined;
      const inserted = new Promise<void>((resolve) => {
        insertedResolver = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        releaseTransaction = resolve;
      });
      const inFlight = second.db.transaction(async (tx) => {
        await tx.insert(events).values({
          campaignId: campaignRow.id,
          kind: "scene",
          title: "Race winner",
          summary: "Inserted concurrently",
          idempotencyKey: "client-event:race",
        });
        insertedResolver?.();
        await gate;
      });
      await inserted;
      const racePromise = recordEvent(db, {
        campaign: campaignRow.id,
        clientEventId: "race",
        title: "Outer event",
        summary: "Outer summary.",
      });
      await new Promise((resolve) => setTimeout(resolve, 80));
      releaseTransaction?.();
      await inFlight;
      const race = await racePromise;
      expect(race.title).toBe("Race winner");

      const failed = await recordEvent(db, {
        campaign: campaignRow.id,
        clientEventId: "fail",
        title: "Failing event",
        summary: "Failing summary.",
      }).catch((caught: unknown) => caught);
      expect(
        (failed as { cause?: { message?: string } }).cause?.message ?? String(failed),
      ).toContain("simulated event unique failure");
      const other = await recordEvent(db, {
        campaign: campaignRow.id,
        clientEventId: "other",
        title: "Other failing event",
        summary: "Other failing summary.",
      }).catch((caught: unknown) => caught);
      expect((other as { cause?: { message?: string } }).cause?.message ?? String(other)).toContain(
        "simulated event other failure",
      );
    } finally {
      await second.close();
      await sql.unsafe("drop trigger if exists test_event_fail_trigger on events");
      await sql.unsafe("drop function if exists test_event_fail()");
    }

    await expect(
      updateEvent(db, { campaign: campaignRow.id, event: randomUUID(), title: "Missing" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const updated = await updateEvent(db, {
      campaign: campaignRow.id,
      event: first.id,
      title: "Updated event",
      summary: "Updated summary.",
      details: "Updated details.",
      worldYear: 11,
      worldDateLabel: "Thaw",
      worldTimeOfDay: "dawn",
      location: "Keep",
      importance: 5,
      tags: ["updated"],
    });
    expect(updated).toMatchObject({ title: "Updated event", worldYear: 11, importance: 5 });
    const minimal = await updateEvent(db, {
      campaign: campaignRow.id,
      event: first.id,
      title: "Minimal update",
    });
    expect(minimal.title).toBe("Minimal update");

    const next = await recordEvent(db, {
      campaign: campaignRow.id,
      title: "Second event",
      summary: "Second summary.",
      participants: ["Kael", "Mira"],
    });
    const recent = await getRecentEvents(db, campaignRow.id, 10, true);
    expect(recent.length).toBeGreaterThanOrEqual(3);
    expect(await getLatestTurn(db, campaignRow.id)).toBeNull();
    await commitTurn(db, {
      campaign: campaignRow.id,
      summary: "Turn summary.",
      participants: ["Kael"],
    });
    expect((await getLatestTurn(db, campaignRow.id))?.title).toBe("Turn summary.");
    expect(await getEventsForCharacters(db, campaignRow.id, [])).toEqual(new Map());
    const grouped = await getEventsForCharacters(db, campaignRow.id, [kael.id, mira.id], 10, false);
    expect(grouped.get(kael.id)?.length).toBeGreaterThan(0);
    expect(grouped.get(mira.id)?.length).toBeGreaterThan(0);
    expect(
      (await getEventsForCharacter(db, campaignRow.id, kael.id, 5, true)).length,
    ).toBeGreaterThan(0);

    const pageOne = await listEvents(db, { campaignId: campaignRow.id, limit: 1 });
    expect(pageOne.nextCursor).toBeTruthy();
    const pageTwo = await listEvents(db, {
      campaignId: campaignRow.id,
      limit: 1,
      cursor: pageOne.nextCursor!,
    });
    expect(pageTwo.items[0]?.id).not.toBe(pageOne.items[0]?.id);
    await expect(
      listEvents(db, { campaignId: campaignRow.id, cursor: "invalid-cursor" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const filtered = await listEvents(db, {
      campaignId: campaignRow.id,
      kind: "scene",
      character: "Kael",
      faction: "Guild",
      q: "Updated",
      includeTurns: false,
      limit: 10,
    });
    expect(filtered.items.some((item) => item.id === first.id)).toBe(true);
    expect(next.id).toBeTruthy();
  });
});

describe("faction edge coverage", () => {
  it("updates every faction field and summarizes long descriptions", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const faction = await createFaction(db, {
      campaign: campaignRow.id,
      name: "Harbor Guild",
      description: "short",
    });
    const updated = await updateFaction(db, {
      campaign: campaignRow.id,
      faction: faction.id,
      name: "Dock Guild",
      description: "d".repeat(300),
      ideology: "Tide law",
      goals: "Own the docks",
      currentAgenda: "Find the ledger",
      resources: "Fast boats",
      headquarters: "Salt House",
      status: "hidden",
      influence: 80,
      icon: "⚓",
      tags: ["tide"],
      importance: 5,
    });
    expect(updated).toMatchObject({
      name: "Dock Guild",
      ideology: "Tide law",
      goals: "Own the docks",
      currentAgenda: "Find the ledger",
      resources: "Fast boats",
      headquarters: "Salt House",
      status: "hidden",
      influence: 80,
      importance: 5,
      tags: ["tide"],
    });
    expect(updated.summary?.endsWith("...")).toBe(true);
    const partial = await updateFaction(db, {
      campaign: campaignRow.id,
      faction: faction.id,
      status: "active",
    });
    expect(partial.name).toBe("Dock Guild");
    expect(partial.status).toBe("active");
    const renamed = await updateFaction(db, {
      campaign: campaignRow.id,
      faction: faction.id,
      name: "Dock Guild",
    });
    expect(renamed.status).toBe("active");

    const page = await listFactionPage(db, { campaignId: campaignRow.id });
    expect(page.items[0]?.summary?.endsWith("...")).toBe(true);
    const queryPage = await listFactionPage(db, {
      campaignId: campaignRow.id,
      q: "Guild",
      status: "active",
    });
    expect(queryPage.items).toHaveLength(1);
  });

  it("validates importance cursors, filters and paginates both sort modes", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const guild = await createFaction(db, {
      campaign: campaignRow.id,
      name: "Harbor Guild",
      importance: 4,
      influence: 60,
    });
    const crown = await createFaction(db, {
      campaign: campaignRow.id,
      name: "Ashen Crown",
      importance: 4,
      influence: 50,
    });
    const first = await listFactionPage(db, {
      campaignId: campaignRow.id,
      sort: "importance",
      limit: 1,
    });
    expect(first.nextCursor).toBeTruthy();
    const second = await listFactionPage(db, {
      campaignId: campaignRow.id,
      sort: "importance",
      limit: 1,
      cursor: first.nextCursor!,
    });
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
    expect(second.nextCursor).toBeNull();

    const normalFirst = await listFactionPage(db, { campaignId: campaignRow.id, limit: 1 });
    expect(normalFirst.nextCursor).toBeTruthy();
    const normalSecond = await listFactionPage(db, {
      campaignId: campaignRow.id,
      limit: 1,
      cursor: normalFirst.nextCursor!,
    });
    expect(normalSecond.items).toHaveLength(1);

    const encode = (value: unknown) =>
      Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
    const id = randomUUID();
    const invalidCursors = [
      "x".repeat(513),
      encode("not json"),
      encode({ importance: "4", influence: 1, name: "A", id }),
      encode({ importance: 4.5, influence: 1, name: "A", id }),
      encode({ importance: 4, influence: "1", name: "A", id }),
      encode({ importance: 4, influence: 1.5, name: "A", id }),
      encode({ importance: 4, influence: 1, name: 5, id }),
      encode({ importance: 4, influence: 1, name: "a".repeat(201), id }),
      encode({ importance: 4, influence: 1, name: "A", id: 5 }),
      encode({ importance: 4, influence: 1, name: "A", id: "bad" }),
    ];
    for (const cursor of invalidCursors) {
      await expect(
        listFactionPage(db, {
          campaignId: campaignRow.id,
          sort: "importance",
          cursor,
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    await expect(
      listFactionPage(db, { campaignId: campaignRow.id, cursor: "invalid-normal" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const empty = await listFactionPage(db, {
      campaignId: campaignRow.id,
      status: "nonexistent",
    });
    expect(empty).toEqual({ items: [], nextCursor: null });

    expect(crown.id).not.toBe(guild.id);
  });

  it("returns faction details with image attribution and empty pc standing", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const faction = await createFaction(db, {
      campaign: campaignRow.id,
      name: "No Pc Guild",
      description: "Faction description",
      ideology: "Order",
      goals: "Quiet",
      currentAgenda: "Watch",
      resources: "Coin",
      headquarters: "Hall",
    });
    const [mediaRow] = await db
      .insert(media)
      .values({
        sha256: "c".repeat(64),
        storageKey: "emblem/cc/faction",
        kind: "emblem",
        origin: "generated",
        mimeType: "image/webp",
        width: 10,
        height: 10,
        byteSize: 100,
        variants: {},
        credit: "Artist",
      })
      .returning({ id: media.id });
    await db.update(factions).set({ imageId: mediaRow!.id }).where(eq(factions.id, faction.id));
    const detail = await getFactionById(db, campaignRow.id, faction.id);
    expect(detail.imageAttribution).toMatchObject({ credit: "Artist" });
    expect(detail.memberCount).toBe(0);
    const page = await listFactionPage(db, { campaignId: campaignRow.id });
    expect(page.items[0]).toMatchObject({ standing: null, memberCount: 0 });
  });

  it("handles member, relation and reputation update combinations", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const pc = await createCharacter(db, { campaign: campaignRow.id, name: "Kael", role: "pc" });
    const guild = await createFaction(db, { campaign: campaignRow.id, name: "Harbor Guild" });
    const crown = await createFaction(db, { campaign: campaignRow.id, name: "Ashen Crown" });

    await setFactionMember(db, {
      campaign: campaignRow.id,
      faction: guild.name,
      character: pc.name,
      rank: "captain",
      status: "former",
      notes: "Retired",
    });
    const member = await setFactionMember(db, {
      campaign: campaignRow.id,
      faction: guild.name,
      character: pc.name,
      notes: "Still around",
    });
    expect(member).toMatchObject({ rank: "captain", status: "former", notes: "Still around" });

    await expect(
      setFactionRelation(db, {
        campaign: campaignRow.id,
        from: guild.name,
        to: guild.name,
        kind: "self",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const neutral = await setFactionRelation(db, {
      campaign: campaignRow.id,
      from: guild.name,
      to: crown.name,
    });
    expect(neutral.kind).toBe("neutral");
    const rival = await setFactionRelation(db, {
      campaign: campaignRow.id,
      from: guild.name,
      to: crown.name,
      kind: "rival",
      affinity: -30,
      notes: "Old feud",
    });
    expect(rival.affinity).toBe(-30);
    await expect(
      setFactionRelation(db, {
        campaign: campaignRow.id,
        from: guild.name,
        to: crown.name,
        affinity: 10,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const updatedNeutral = await setFactionRelation(db, {
      campaign: campaignRow.id,
      from: guild.name,
      to: crown.name,
      kind: "neutral",
      notes: "Truce",
    });
    expect(updatedNeutral).toMatchObject({ kind: "neutral", notes: "Truce" });
    const updatedRival = await setFactionRelation(db, {
      campaign: campaignRow.id,
      from: guild.name,
      to: crown.name,
      kind: "rival",
      affinity: 15,
    });
    expect(updatedRival).toMatchObject({ kind: "rival", affinity: 15, notes: "Old feud" });
    expect(await db.select().from(factionRelations)).toHaveLength(2);

    const rep = await setFactionReputation(db, {
      campaign: campaignRow.id,
      faction: guild.name,
      character: pc.name,
      standing: 20,
      title: "Honored",
      notes: "Helped us",
    });
    expect(rep).toMatchObject({ standing: 20, title: "Honored", notes: "Helped us" });
    const repTitleOnly = await setFactionReputation(db, {
      campaign: campaignRow.id,
      faction: guild.name,
      character: pc.name,
      title: "Captain",
    });
    expect(repTitleOnly).toMatchObject({ standing: 20, title: "Captain", notes: "Helped us" });
    const repStandingOnly = await setFactionReputation(db, {
      campaign: campaignRow.id,
      faction: guild.name,
      character: pc.name,
      standing: 25,
    });
    expect(repStandingOnly).toMatchObject({ standing: 25, title: "Captain", notes: "Helped us" });
  });
});

describe("bounded holder collections", () => {
  it("marks item and skill holder lists truncated after the row cap", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const item = await createItem(db, { campaign: campaignRow.id, name: "Bulk Item" });
    const skill = await createSkill(db, { campaign: campaignRow.id, name: "Bulk Skill" });
    await suite.handle.sql.unsafe(`
      insert into characters (id, campaign_id, name)
      select gen_random_uuid(), '${campaignRow.id}', 'Bulk Holder ' || g
      from generate_series(1, 5001) g
    `);
    await suite.handle.sql.unsafe(`
      insert into inventory (id, character_id, item_id)
      select gen_random_uuid(), id, '${item.id}'
      from characters where campaign_id = '${campaignRow.id}'
    `);
    await suite.handle.sql.unsafe(`
      insert into character_skills (character_id, skill_id)
      select id, '${skill.id}'
      from characters where campaign_id = '${campaignRow.id}'
    `);
    const itemViews = await getItemViews(db, campaignRow.id, [item.id]);
    expect(itemViews[0]?.holders).toHaveLength(5000);
    expect(itemViews[0]?.truncated).toContain("holders");
    const skillViews = await getSkillViews(db, campaignRow.id, [skill.id]);
    expect(skillViews[0]?.holders).toHaveLength(5000);
    expect(skillViews[0]?.truncated).toContain("holders");
  }, 60_000);
});

describe("character edge coverage", () => {
  it("deduplicates pc relationships and exposes listKeyNpcs relationships", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const kael = await createCharacter(db, {
      campaign: campaignRow.id,
      name: "Kael",
      role: "pc",
      aliases: ["The Quiet"],
    });
    const mira = await createCharacter(db, {
      campaign: campaignRow.id,
      name: "Mira",
      role: "npc",
      importance: 5,
    });
    await createCharacter(db, { campaign: campaignRow.id, name: "Bram", role: "npc" });
    await createCharacter(db, { campaign: campaignRow.id, name: "Nora", role: "npc" });
    await setRelationship(db, {
      campaign: campaignRow.id,
      from: kael.name,
      to: mira.name,
      kind: "ally",
      affinity: 20,
      trust: 30,
    });
    await setRelationship(db, {
      campaign: campaignRow.id,
      from: kael.name,
      to: mira.name,
      kind: "rival",
      affinity: -10,
      trust: 5,
    });
    const npcs = await listCharacters(db, { campaignId: campaignRow.id, role: "npc" });
    expect(npcs.items.find((item) => item.name === "Mira")?.relationship?.kind).toBe("ally");
    const keyNpcs = await listKeyNpcs(db, campaignRow.id, 3);
    expect(keyNpcs.find((item) => item.name === "Mira")?.relationship).toMatchObject({
      kind: "ally",
      affinity: 20,
      trust: 30,
    });
    expect(keyNpcs.every((item) => item.relationship !== undefined)).toBe(true);

    const noPc = await campaign("No Pc Crown");
    await createCharacter(db, { campaign: noPc.id, name: "Only Npc", role: "npc" });
    const noPcNpcs = await listKeyNpcs(db, noPc.id, 3);
    expect(noPcNpcs[0]?.relationship).toBeNull();
    expect(await listKeyNpcs(db, noPc.id, 0)).toHaveLength(1);
  });

  it("updates every character field and returns enriched detail sheets", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const pc = await createCharacter(db, {
      campaign: campaignRow.id,
      name: "Kael",
      role: "pc",
    });
    const updated = await updateCharacter(db, {
      campaign: campaignRow.id,
      character: pc.id,
      name: "Kael the Quiet",
      role: "npc",
      status: "missing",
      summary: "Summary",
      description: "Description",
      personality: "Personality",
      backstory: "Backstory",
      appearance: "Appearance",
      aliases: ["Quiet"],
      tags: ["tag"],
      importance: 5,
    });
    expect(updated).toMatchObject({
      name: "Kael the Quiet",
      role: "npc",
      status: "missing",
      summary: "Summary",
      description: "Description",
      personality: "Personality",
      backstory: "Backstory",
      appearance: "Appearance",
      aliases: ["Quiet"],
      tags: ["tag"],
      importance: 5,
    });
    const minimal = await updateCharacter(db, {
      campaign: campaignRow.id,
      character: pc.id,
      summary: "Only summary",
    });
    expect(minimal.summary).toBe("Only summary");
    expect(minimal.role).toBe("npc");

    const faction = await createFaction(db, { campaign: campaignRow.id, name: "Guild" });
    await setFactionMember(db, {
      campaign: campaignRow.id,
      faction: faction.name,
      character: updated.name,
      rank: "scout",
    });
    const [mediaRow] = await db
      .insert(media)
      .values({
        sha256: "b".repeat(64),
        storageKey: "portrait/bb/character",
        kind: "portrait",
        origin: "upload",
        mimeType: "image/webp",
        width: 10,
        height: 10,
        byteSize: 100,
        variants: {},
        credit: "Artist",
      })
      .returning({ id: media.id });
    await db.update(characters).set({ imageId: mediaRow!.id }).where(eq(characters.id, pc.id));
    const detail = await getCharacterById(db, campaignRow.id, pc.id);
    expect(detail.factions[0]).toMatchObject({ name: "Guild", rank: "scout" });
    expect(detail.imageAttribution).toMatchObject({ credit: "Artist" });
    expect(detail.placeholder).toBe("none");
  });

  it("bulk-loads rich character collections with previews and bounds", async () => {
    const db = suite.handle.db;
    const campaignRow = await campaign();
    const kael = await createCharacter(db, {
      campaign: campaignRow.id,
      name: "Kael",
      role: "pc",
      description: "long description ".repeat(5),
      backstory: "long backstory ".repeat(5),
    });
    const mira = await createCharacter(db, {
      campaign: campaignRow.id,
      name: "Mira",
      role: "npc",
      summary: "Ally",
    });
    const bram = await createCharacter(db, { campaign: campaignRow.id, name: "Bram", role: "npc" });
    const orphan = await createCharacter(db, {
      campaign: campaignRow.id,
      name: "Orphan",
      role: "npc",
    });
    const external = await createCharacter(db, {
      campaign: campaignRow.id,
      name: "External",
      role: "npc",
    });
    await setRelationship(db, {
      campaign: campaignRow.id,
      from: kael.name,
      to: mira.name,
      kind: "ally",
      notes: "A long note ".repeat(5),
    });
    await setRelationship(db, {
      campaign: campaignRow.id,
      from: kael.name,
      to: external.name,
      kind: "rival",
    });
    await setRelationship(db, {
      campaign: campaignRow.id,
      from: kael.name,
      to: bram.name,
      kind: "informant",
    });
    const [imageRow] = await db
      .insert(media)
      .values({
        sha256: "a".repeat(64),
        storageKey: "portrait/aa/bulk",
        kind: "portrait",
        origin: "upload",
        mimeType: "image/webp",
        width: 10,
        height: 10,
        byteSize: 100,
        variants: {},
      })
      .returning({ id: media.id });
    await db.update(characters).set({ imageId: imageRow!.id }).where(eq(characters.id, kael.id));

    await defineStats(db, [
      { campaign: campaignRow.id, key: "hp", name: "Health", minValue: 0, maxValue: 20 },
      { campaign: campaignRow.id, key: "mana", name: "Mana", minValue: 0, maxValue: 10 },
    ]);
    await setCharacterStats(db, {
      campaign: campaignRow.id,
      character: kael.name,
      stats: [{ key: "hp", value: 7, maxValue: 15 }],
    });
    const skillOne = await createSkill(db, {
      campaign: campaignRow.id,
      name: "Alpha",
      description: "long skill description ".repeat(3),
    });
    const skillTwo = await createSkill(db, { campaign: campaignRow.id, name: "Beta" });
    for (const skill of [skillOne, skillTwo]) {
      await assignSkill(db, {
        campaign: campaignRow.id,
        character: kael.name,
        skill: skill.id,
        mastery: 30,
        notes: "skill note",
      });
    }
    const itemOne = await createItem(db, {
      campaign: campaignRow.id,
      name: "Item One",
      lore: "item lore",
    });
    const itemTwo = await createItem(db, { campaign: campaignRow.id, name: "Item Two" });
    await addInventory(db, {
      campaign: campaignRow.id,
      character: kael.name,
      item: itemOne.id,
      quantity: 1,
      notes: "item note",
    });
    await addInventory(db, {
      campaign: campaignRow.id,
      character: kael.name,
      item: itemTwo.id,
      quantity: 2,
    });
    const factionOne = await createFaction(db, { campaign: campaignRow.id, name: "One" });
    const factionTwo = await createFaction(db, { campaign: campaignRow.id, name: "Two" });
    await setFactionMember(db, {
      campaign: campaignRow.id,
      faction: factionOne.name,
      character: kael.name,
    });
    await setFactionMember(db, {
      campaign: campaignRow.id,
      faction: factionTwo.name,
      character: kael.name,
      rank: "officer",
    });
    await recordEvent(db, {
      campaign: campaignRow.id,
      title: "Event",
      summary: "Event summary",
      details: "long event details ".repeat(5),
      participants: [kael.name],
    });

    expect(await getCharacterDetailsByIds(db, campaignRow.id, [])).toEqual([]);
    expect(await getCharacterDetailsByIds(db, campaignRow.id, [randomUUID()])).toEqual([]);
    const bulk = await getCharacterDetailsByIds(db, campaignRow.id, [
      kael.id,
      mira.id,
      bram.id,
      orphan.id,
    ]);
    const kaelView = bulk.find((row) => row.id === kael.id)!;
    expect(kaelView.stats).toHaveLength(2);
    expect(kaelView.stats.find((stat) => stat.key === "hp")?.maxValue).toBe("15");
    expect(kaelView.skills).toHaveLength(2);
    expect(kaelView.inventory).toHaveLength(2);
    expect(kaelView.factions).toHaveLength(2);
    expect(kaelView.relationships.length).toBeGreaterThanOrEqual(2);
    expect(kaelView.imageAttribution).not.toBeNull();
    expect(kaelView.events.some((event) => event.title === "Event")).toBe(true);
    expect(bulk.find((row) => row.id === mira.id)?.relationship).toMatchObject({ kind: "ally" });
    expect(bulk.find((row) => row.id === bram.id)?.relationship).toMatchObject({
      kind: "informant",
    });
    expect(bulk.find((row) => row.id === orphan.id)?.relationship).toBeNull();
    expect(mira.id).toBeTruthy();

    const truncated = ["skills"];
    const bounded = await getCharacterDetailsByIds(db, campaignRow.id, [kael.id], truncated, {
      maxTextChars: 20,
      maxChildRows: 1,
      maxRelationshipRows: 1,
    });
    expect(bounded[0]?.description?.length).toBeLessThanOrEqual(20);
    expect(bounded[0]?.skills).toHaveLength(1);
    expect(bounded[0]?.inventory).toHaveLength(1);
    expect(truncated).toEqual(
      expect.arrayContaining(["skills", "inventory", "relationships", "characterText"]),
    );
  });
});
