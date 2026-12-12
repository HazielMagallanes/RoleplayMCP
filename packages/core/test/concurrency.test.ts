import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type DatabaseHandle } from "../src/db/client.js";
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
  getFactionById,
  setCampaignTheme,
  setRelationship,
} from "../src/index.js";
import { startTestDatabase, type TestDatabase } from "./test-db.js";

let testDb: TestDatabase;
let second: DatabaseHandle;

beforeAll(async () => {
  testDb = await startTestDatabase();
  second = createDatabase(testDb.connectionString, { max: 5 });
}, 120_000);

afterAll(async () => {
  await second.close();
  await testDb.stop();
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
}, 30_000);

async function fixture() {
  const campaign = await createCampaign(testDb.handle.db, {
    name: "Concurrency Crown",
    premise: "Concurrent writes.",
  });
  const pc = await createCharacter(testDb.handle.db, {
    campaign: campaign.id,
    name: "Kael",
    role: "pc",
  });
  return { campaign, pc };
}

function turnInput(
  campaign: string,
  index: number,
  changes: Parameters<typeof commitTurn>[1]["changes"],
) {
  return {
    campaign,
    clientTurnId: `concurrency-${index}`,
    summary: `Concurrent turn ${index}`,
    changes,
  };
}

describe("concurrent writes", () => {
  it("applies every stat delta in concurrent turns", async () => {
    const { campaign } = await fixture();
    await defineStats(testDb.handle.db, [
      {
        campaign: campaign.id,
        key: "hp",
        name: "Health",
        minValue: 0,
        maxValue: 20,
        defaultValue: 20,
      },
    ]);

    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        commitTurn(
          index % 2 === 0 ? testDb.handle.db : second.db,
          turnInput(campaign.id, index, [{ op: "stat", character: "Kael", key: "hp", delta: -1 }]),
        ),
      ),
    );

    const detail = await getCharacterById(testDb.handle.db, campaign.id, "Kael");
    expect(detail.stats.find((stat) => stat.key === "hp")?.value).toBe(10);
  });

  it("applies every inventory delta in concurrent turns", async () => {
    const { campaign } = await fixture();
    await createItem(testDb.handle.db, { campaign: campaign.id, name: "Torch" });

    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        commitTurn(
          index % 2 === 0 ? testDb.handle.db : second.db,
          turnInput(campaign.id, index, [
            { op: "inventory", character: "Kael", item: "Torch", quantityDelta: 1 },
          ]),
        ),
      ),
    );

    const detail = await getCharacterById(testDb.handle.db, campaign.id, "Kael");
    expect(detail.inventory.find((entry) => entry.name === "Torch")?.quantity).toBe(10);
  });

  it("applies every skill delta in concurrent turns", async () => {
    const { campaign } = await fixture();
    await createSkill(testDb.handle.db, { campaign: campaign.id, name: "Stealth" });

    await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        commitTurn(
          index % 2 === 0 ? testDb.handle.db : second.db,
          turnInput(campaign.id, index, [
            { op: "skill", character: "Kael", skill: "Stealth", delta: 10 },
          ]),
        ),
      ),
    );

    const detail = await getCharacterById(testDb.handle.db, campaign.id, "Kael");
    expect(detail.skills.find((skill) => skill.name === "Stealth")?.mastery).toBe(50);
  });

  it("applies every relationship delta in concurrent turns", async () => {
    const { campaign } = await fixture();
    await createCharacter(testDb.handle.db, {
      campaign: campaign.id,
      name: "Mira",
      role: "npc",
    });

    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        commitTurn(
          index % 2 === 0 ? testDb.handle.db : second.db,
          turnInput(campaign.id, index, [
            {
              op: "relationship",
              from: "Kael",
              to: "Mira",
              kind: "ally",
              affinityDelta: 1,
            },
          ]),
        ),
      ),
    );

    const detail = await getCharacterById(testDb.handle.db, campaign.id, "Kael");
    expect(detail.relationships.find((edge) => edge.toName === "Mira")?.affinity).toBe(10);
  });

  it("applies every faction standing delta in concurrent turns", async () => {
    const { campaign } = await fixture();
    await createFaction(testDb.handle.db, { campaign: campaign.id, name: "Guild" });

    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        commitTurn(
          index % 2 === 0 ? testDb.handle.db : second.db,
          turnInput(campaign.id, index, [
            {
              op: "factionReputation",
              faction: "Guild",
              character: "Kael",
              standingDelta: 1,
            },
          ]),
        ),
      ),
    );

    const faction = await getFactionById(testDb.handle.db, campaign.id, "Guild");
    expect(faction.reputations.find((entry) => entry.characterName === "Kael")?.standing).toBe(10);
  });

  it("applies every domain stat adjustment and inventory add", async () => {
    const { campaign } = await fixture();
    await defineStats(testDb.handle.db, [
      {
        campaign: campaign.id,
        key: "mana",
        name: "Mana",
        minValue: 0,
        maxValue: 100,
        defaultValue: 0,
      },
    ]);
    await createItem(testDb.handle.db, { campaign: campaign.id, name: "Herb" });
    await createSkill(testDb.handle.db, { campaign: campaign.id, name: "Herbalism" });

    await Promise.all([
      ...Array.from({ length: 10 }, (_, index) =>
        adjustCharacterStats(index % 2 === 0 ? testDb.handle.db : second.db, {
          campaign: campaign.id,
          character: "Kael",
          stats: [{ key: "mana", delta: 1 }],
        }),
      ),
      ...Array.from({ length: 10 }, (_, index) =>
        addInventory(index % 2 === 0 ? testDb.handle.db : second.db, {
          campaign: campaign.id,
          character: "Kael",
          item: "Herb",
          quantity: 1,
        }),
      ),
      ...Array.from({ length: 5 }, (_, index) =>
        adjustSkill(index % 2 === 0 ? testDb.handle.db : second.db, {
          campaign: campaign.id,
          character: "Kael",
          skill: "Herbalism",
          delta: 10,
        }),
      ),
    ]);

    const detail = await getCharacterById(testDb.handle.db, campaign.id, "Kael");
    expect(detail.stats.find((stat) => stat.key === "mana")?.value).toBe(10);
    expect(detail.inventory.find((entry) => entry.name === "Herb")?.quantity).toBe(10);
    expect(detail.skills.find((skill) => skill.name === "Herbalism")?.mastery).toBe(50);
  });

  it("serializes an absolute relationship set against a turn delta", async () => {
    const { campaign } = await fixture();
    await createCharacter(testDb.handle.db, {
      campaign: campaign.id,
      name: "Mira",
      role: "npc",
    });

    await Promise.all([
      setRelationship(second.db, {
        campaign: campaign.id,
        from: "Kael",
        to: "Mira",
        kind: "ally",
        affinity: 40,
      }),
      commitTurn(
        testDb.handle.db,
        turnInput(campaign.id, 0, [
          { op: "relationship", from: "Kael", to: "Mira", kind: "ally", affinityDelta: 1 },
        ]),
      ),
    ]);

    const detail = await getCharacterById(testDb.handle.db, campaign.id, "Kael");
    const affinity = detail.relationships.find((edge) => edge.toName === "Mira")?.affinity;
    expect(affinity === 40 || affinity === 41).toBe(true);
  });

  it("merges concurrent partial theme updates", async () => {
    const { campaign } = await fixture();

    await Promise.all([
      setCampaignTheme(second.db, {
        campaign: campaign.id,
        theme: { displayFont: "cinzel" },
      }),
      setCampaignTheme(testDb.handle.db, {
        campaign: campaign.id,
        theme: { bodyFont: "source-sans" },
      }),
    ]);

    const detail = await getCampaignDetail(testDb.handle.db, campaign.id);
    expect(detail.theme.displayFont).toBe("cinzel");
    expect(detail.theme.bodyFont).toBe("source-sans");
  });
});
