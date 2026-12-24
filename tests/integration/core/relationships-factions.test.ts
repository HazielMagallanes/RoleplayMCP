import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  AppError,
  createCampaign,
  createCharacter,
  createFaction,
  createItem,
  getFactionById,
  inventory,
  listFactionPage,
  listRelationships,
  recordEvent,
  relationships,
  setFactionMember,
  setFactionRelation,
  setFactionReputation,
  setRelationship,
} from "@roleplay/core";
import { openSuiteDatabase, type SuiteDatabase } from "../../support/database.js";

let suite: SuiteDatabase;
let mediaDir: string;

beforeAll(async () => {
  suite = await openSuiteDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-media-"));
}, 120_000);

afterAll(async () => {
  await suite.close();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await suite.reset();
}, 30_000);

async function campaignFixture() {
  return createCampaign(suite.handle.db, {
    name: "Test Crown",
    genre: "Dark fantasy",
    premise: "A test campaign.",
    worldYear: 12,
    worldDateLabel: "First Frost",
  });
}

describe("relationships", () => {
  it("updates an existing relationship when kind is omitted", async () => {
    const db = suite.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await createCharacter(db, { campaign: campaign.id, name: "Mira", role: "npc" });
    await setRelationship(db, {
      campaign: campaign.id,
      from: pc.name,
      to: "Mira",
      kind: "informant",
      affinity: 10,
      trust: 20,
    });

    const updated = await setRelationship(db, {
      campaign: campaign.id,
      from: pc.name,
      to: "Mira",
      affinity: 30,
    });
    expect(updated.kind).toBe("informant");
    expect(updated.affinity).toBe(30);
    expect(updated.trust).toBe(20);

    const page = await listRelationships(db, { campaign: campaign.id });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.kind).toBe("informant");
  });

  it("requires a kind when the character pair has multiple relationships", async () => {
    const db = suite.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await createCharacter(db, { campaign: campaign.id, name: "Mira", role: "npc" });
    await setRelationship(db, {
      campaign: campaign.id,
      from: pc.name,
      to: "Mira",
      kind: "informant",
    });
    await setRelationship(db, {
      campaign: campaign.id,
      from: pc.name,
      to: "Mira",
      kind: "rival",
    });

    await expect(
      setRelationship(db, { campaign: campaign.id, from: pc.name, to: "Mira", affinity: 5 }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("paginates relationship edges", async () => {
    const db = suite.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    await createCharacter(db, { campaign: campaign.id, name: "Mira", role: "npc" });
    await createCharacter(db, { campaign: campaign.id, name: "Bram", role: "npc" });
    await setRelationship(db, { campaign: campaign.id, from: pc.name, to: "Mira", kind: "ally" });
    await setRelationship(db, { campaign: campaign.id, from: pc.name, to: "Bram", kind: "ally" });

    const first = await listRelationships(db, { campaign: campaign.id, limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeTruthy();
    const second = await listRelationships(db, {
      campaign: campaign.id,
      limit: 1,
      cursor: first.nextCursor!,
    });
    expect(second.items).toHaveLength(1);
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
  });
});

describe("campaign integrity", () => {
  it("rejects cross-campaign relationships at the database layer", async () => {
    const db = suite.handle.db;
    const first = await campaignFixture();
    const second = await createCampaign(db, { name: "Other Crown" });
    const firstPc = await createCharacter(db, {
      campaign: first.id,
      name: "Kael",
      role: "pc",
    });
    const secondPc = await createCharacter(db, {
      campaign: second.id,
      name: "Mira",
      role: "npc",
    });

    try {
      await db.insert(relationships).values({
        campaignId: first.id,
        fromCharacterId: firstPc.id,
        toCharacterId: secondPc.id,
        kind: "impossible",
      });
      throw new Error("cross-campaign relationship insert unexpectedly succeeded");
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause;
      expect(`${String(error)} ${String(cause)}`).toMatch(/cross-campaign/i);
    }
  });

  it("rejects cross-campaign inventory provenance at the database layer", async () => {
    const db = suite.handle.db;
    const first = await campaignFixture();
    const second = await createCampaign(db, { name: "Other Crown" });
    const firstPc = await createCharacter(db, {
      campaign: first.id,
      name: "Kael",
      role: "pc",
    });
    const item = await createItem(db, { campaign: first.id, name: "Relic" });
    const foreignEvent = await recordEvent(db, {
      campaign: second.id,
      title: "Elsewhere",
      summary: "An event in another campaign.",
    });

    try {
      await db.insert(inventory).values({
        characterId: firstPc.id,
        itemId: item.id,
        acquiredEventId: foreignEvent.id,
      });
      throw new Error("cross-campaign inventory insert unexpectedly succeeded");
    } catch (error) {
      const cause = (error as { cause?: unknown }).cause;
      expect(`${String(error)} ${String(cause)}`).toMatch(/cross-campaign/i);
    }
  });
});

describe("factions", () => {
  it("tracks membership, relations and standing", async () => {
    const db = suite.handle.db;
    const campaign = await campaignFixture();
    const pc = await createCharacter(db, { campaign: campaign.id, name: "Kael", role: "pc" });
    const guild = await createFaction(db, {
      campaign: campaign.id,
      name: "Harbor Guild",
      influence: 60,
    });
    await createFaction(db, {
      campaign: campaign.id,
      name: "Ashen Crown",
      influence: 80,
    });
    await setFactionMember(db, {
      campaign: campaign.id,
      faction: guild.name,
      character: pc.name,
      rank: "associate",
    });
    await setFactionReputation(db, {
      campaign: campaign.id,
      faction: guild.name,
      character: pc.name,
      standing: -15,
      notes: "Useful but watched.",
    });
    await setFactionRelation(db, {
      campaign: campaign.id,
      from: guild.name,
      to: "Ashen Crown",
      kind: "rival",
      affinity: -40,
      notes: "The crown wants the ledger.",
    });

    const detail = await getFactionById(db, campaign.id, guild.id);
    expect(detail.members[0]?.characterName).toBe("Kael");
    expect(detail.reputations[0]?.standing).toBe(-15);
    expect(detail.relations[0]?.fromName).toBe("Harbor Guild");
    expect(detail.relations[0]?.toName).toBe("Ashen Crown");
    expect(detail.relations[0]?.kind).toBe("rival");

    const list = await listFactionPage(db, { campaign: campaign.id });
    expect(list.items.find((faction) => faction.name === "Harbor Guild")?.standing).toBe(-15);
    expect(list.items.find((faction) => faction.name === "Ashen Crown")?.standing).toBeNull();

    await setFactionMember(db, {
      campaign: campaign.id,
      faction: guild.name,
      character: pc.name,
      status: "former",
    });
    await setFactionMember(db, {
      campaign: campaign.id,
      faction: guild.name,
      character: pc.name,
      rank: "captain",
    });
    await setFactionReputation(db, {
      campaign: campaign.id,
      faction: guild.name,
      character: pc.name,
      notes: "Still watched.",
    });
    await setFactionRelation(db, {
      campaign: campaign.id,
      from: guild.name,
      to: "Ashen Crown",
      notes: "The crown still wants the ledger.",
    });

    const partial = await getFactionById(db, campaign.id, guild.id);
    expect(partial.members[0]?.status).toBe("former");
    expect(partial.members[0]?.rank).toBe("captain");
    expect(partial.reputations[0]?.standing).toBe(-15);
    expect(partial.relations[0]?.kind).toBe("rival");
    expect(partial.relations[0]?.affinity).toBe(-40);
  });
});
