import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  characters,
  createCampaign,
  createCharacter,
  createFaction,
  createItem,
  createSkill,
  factions,
  resolveCampaign,
  resolveCampaignRecord,
  resolveCampaignShell,
  resolveCharacter,
  resolveCharacterRecord,
  resolveCharacters,
  resolveFaction,
  resolveFactionRecord,
  resolveFactions,
  resolveItem,
  resolveSkill,
  skills,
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

async function campaigns() {
  const db = testDb.handle.db;
  const alpha = await createCampaign(db, {
    name: "Alpha Crown",
    premise: "The first campaign.",
    worldYear: 12,
  });
  const beta = await createCampaign(db, { name: "Beta Crown" });
  return { db, alpha, beta };
}

describe("campaign resolution", () => {
  it("resolves by id, slug, name, explicit default and ignores surrounding whitespace", async () => {
    const { db, alpha, beta } = await campaigns();
    await expect(resolveCampaign(db, alpha.id)).resolves.toMatchObject({ id: alpha.id });
    await expect(resolveCampaign(db, "  ALPHA-CROWN  ")).resolves.toMatchObject({
      id: alpha.id,
    });
    await expect(resolveCampaign(db, "beta crown")).resolves.toMatchObject({ id: beta.id });
    await expect(resolveCampaign(db, "  ", "beta-crown")).resolves.toMatchObject({
      id: beta.id,
    });
    await expect(resolveCampaign(db, "alpha-crown", "beta-crown")).resolves.toMatchObject({
      id: alpha.id,
    });
  });

  it("auto-selects a single campaign and reports ambiguity when no reference is supplied", async () => {
    const db = testDb.handle.db;
    const only = await createCampaign(db, { name: "Only Crown" });
    await expect(resolveCampaign(db)).resolves.toMatchObject({ id: only.id });

    const second = await createCampaign(db, { name: "Second Crown" });
    const error = await resolveCampaign(db).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: "AMBIGUOUS", status: 409 });
    expect((error as { candidates: { id: string }[] }).candidates.map((item) => item.id)).toEqual(
      expect.arrayContaining([only.id, second.id]),
    );
  });

  it("reports no active campaign, name ambiguity and missing references", async () => {
    const db = testDb.handle.db;
    await expect(resolveCampaign(db)).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });

    await createCampaign(db, { name: "Twin Crown" });
    await createCampaign(db, { name: "Twin Crown" });
    await expect(resolveCampaign(db, "twin crown")).rejects.toMatchObject({
      code: "AMBIGUOUS",
      status: 409,
    });
    await expect(resolveCampaign(db, "00000000-0000-4000-8000-000000000099")).rejects.toMatchObject(
      { code: "NOT_FOUND" },
    );
    await expect(resolveCampaign(db, "missing")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("loads the full record and the bounded shell for a resolved campaign", async () => {
    const { db, alpha } = await campaigns();
    const record = await resolveCampaignRecord(db, "alpha-crown");
    expect(record).toMatchObject({
      id: alpha.id,
      name: "Alpha Crown",
      premise: "The first campaign.",
    });
    const shell = await resolveCampaignShell(db, alpha.id);
    expect(shell).toMatchObject({ id: alpha.id, slug: "alpha-crown", worldYear: 12 });
  });
});

describe("character resolution", () => {
  it("resolves a batch by id, case-insensitive name and alias while deduplicating refs", async () => {
    const { db, alpha, beta } = await campaigns();
    const kael = await createCharacter(db, {
      campaign: alpha.id,
      name: "Kael",
      role: "pc",
      aliases: ["The Quiet"],
    });
    const mira = await createCharacter(db, {
      campaign: alpha.id,
      name: "Mira Voss",
      role: "npc",
    });
    await createCharacter(db, { campaign: beta.id, name: "Kael", role: "pc" });

    const resolved = await resolveCharacters(db, alpha.id, [
      " kael ",
      kael.id,
      "mira voss",
      "the quiet",
      "",
    ]);
    expect(resolved.map((item) => item.id)).toEqual([kael.id, kael.id, mira.id, kael.id]);
    await expect(resolveCharacters(db, alpha.id, ["  "])).resolves.toEqual([]);
  });

  it("rejects missing and ambiguous batch references with candidates", async () => {
    const { db, alpha } = await campaigns();
    await db.insert(characters).values([
      { campaignId: alpha.id, name: "Twin", role: "npc" },
      { campaignId: alpha.id, name: "Twin", role: "npc" },
    ]);
    await expect(resolveCharacters(db, alpha.id, ["nobody"])).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const error = await resolveCharacters(db, alpha.id, ["twin"]).catch(
      (caught: unknown) => caught,
    );
    expect(error).toMatchObject({ code: "AMBIGUOUS", status: 409 });
    expect((error as { candidates: unknown[] }).candidates).toHaveLength(2);
  });

  it("resolves single characters/records and detects alias collisions", async () => {
    const { db, alpha } = await campaigns();
    const kael = await createCharacter(db, {
      campaign: alpha.id,
      name: "Kael",
      role: "pc",
      summary: "A compact record.",
      aliases: ["Shadow"],
    });
    const mira = await createCharacter(db, {
      campaign: alpha.id,
      name: "Mira",
      role: "npc",
      aliases: ["shadow"],
    });

    await expect(resolveCharacter(db, alpha.id, kael.id)).resolves.toMatchObject({ name: "Kael" });
    await expect(resolveCharacter(db, alpha.id, "SHADOW")).rejects.toMatchObject({
      code: "AMBIGUOUS",
    });
    const record = await resolveCharacterRecord(db, alpha.id, "KAEL");
    expect(record).toMatchObject({ id: kael.id, summary: "A compact record." });
    await expect(resolveCharacter(db, alpha.id, "missing")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      resolveCharacterRecord(db, alpha.id, "00000000-0000-4000-8000-000000000099"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(mira.id).toBeTruthy();
  });

  it("does not resolve entities owned by another campaign", async () => {
    const { db, alpha, beta } = await campaigns();
    const foreign = await createCharacter(db, {
      campaign: beta.id,
      name: "Foreign",
      role: "npc",
    });
    await expect(resolveCharacter(db, alpha.id, foreign.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(resolveCharacter(db, alpha.id, "Foreign")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("faction, skill and item resolution", () => {
  it("resolves factions in batch and singly by id or case-insensitive name", async () => {
    const { db, alpha, beta } = await campaigns();
    const guild = await createFaction(db, { campaign: alpha.id, name: "Harbor Guild" });
    await createFaction(db, { campaign: beta.id, name: "Harbor Guild" });

    await expect(
      resolveFactions(db, alpha.id, [guild.id, "harbor guild", "HARBOR GUILD"]),
    ).resolves.toEqual([
      { id: guild.id, name: "Harbor Guild" },
      { id: guild.id, name: "Harbor Guild" },
      { id: guild.id, name: "Harbor Guild" },
    ]);
    await expect(resolveFaction(db, alpha.id, guild.id)).resolves.toMatchObject({ id: guild.id });
    await expect(resolveFactionRecord(db, alpha.id, "harbor guild")).resolves.toMatchObject({
      id: guild.id,
    });
    await expect(resolveFactions(db, alpha.id, ["missing"])).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(resolveFaction(db, alpha.id, "missing")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(resolveFactionRecord(db, alpha.id, "missing")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("reports ambiguous factions and duplicate catalogue names", async () => {
    const { db, alpha } = await campaigns();
    await db.insert(factions).values([
      { campaignId: alpha.id, name: "Duplicate" },
      { campaignId: alpha.id, name: "Duplicate" },
    ]);
    await expect(resolveFactions(db, alpha.id, ["duplicate"])).rejects.toMatchObject({
      code: "AMBIGUOUS",
    });
    await expect(resolveFaction(db, alpha.id, "duplicate")).rejects.toMatchObject({
      code: "AMBIGUOUS",
    });
    await expect(resolveFactionRecord(db, alpha.id, "duplicate")).rejects.toMatchObject({
      code: "AMBIGUOUS",
    });

    await createSkill(db, { campaign: alpha.id, name: "Stealth" });
    await db.insert(skills).values({ campaignId: alpha.id, name: "Stealth" });
    await expect(resolveSkill(db, alpha.id, "stealth")).rejects.toMatchObject({
      code: "AMBIGUOUS",
    });
  });

  it("resolves skills and items by id and name and rejects missing names", async () => {
    const { db, alpha } = await campaigns();
    const skill = await createSkill(db, { campaign: alpha.id, name: "Shadowstep" });
    const item = await createItem(db, { campaign: alpha.id, name: "Guild Token" });

    await expect(resolveSkill(db, alpha.id, skill.id)).resolves.toMatchObject({ id: skill.id });
    await expect(resolveSkill(db, alpha.id, "SHADOWSTEP")).resolves.toMatchObject({
      id: skill.id,
    });
    await expect(resolveItem(db, alpha.id, item.id)).resolves.toMatchObject({ id: item.id });
    await expect(resolveItem(db, alpha.id, "guild token")).resolves.toMatchObject({
      id: item.id,
    });
    await expect(resolveSkill(db, alpha.id, "missing")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(resolveItem(db, alpha.id, "missing")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
