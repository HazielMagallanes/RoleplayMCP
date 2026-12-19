import { DEFAULT_THEME } from "@roleplay/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  campaigns,
  createCampaign,
  getCampaignDetail,
  getCampaignShell,
  listCampaigns,
  setWorldTime,
  updateCampaign,
  updateCampaignSettings,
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

describe("campaign settings and shell", () => {
  it("updates image-policy settings partially and preserves the omitted gate", async () => {
    const db = testDb.handle.db;
    const campaign = await createCampaign(db, {
      name: "Settings Crown",
      autoImagesEnabled: false,
    });
    expect(campaign).toMatchObject({ autoImagesEnabled: false, allowAnyImageHost: false });

    const autoOnly = await updateCampaignSettings(db, {
      campaign: campaign.id,
      autoImagesEnabled: true,
    });
    expect(autoOnly).toMatchObject({ autoImagesEnabled: true, allowAnyImageHost: false });

    const allowOnly = await updateCampaignSettings(db, {
      campaign: campaign.slug,
      allowAnyImageHost: true,
    });
    expect(allowOnly).toMatchObject({ autoImagesEnabled: true, allowAnyImageHost: true });

    const persisted = await getCampaignDetail(db, campaign.id);
    expect(persisted).toMatchObject({ autoImagesEnabled: true, allowAnyImageHost: true });
  });

  it("returns a compact shell for a campaign", async () => {
    const db = testDb.handle.db;
    const campaign = await createCampaign(db, {
      name: "Shell Crown",
      genre: "Dark fantasy",
      worldYear: 12,
    });
    const shell = await getCampaignShell(db, campaign.slug);
    expect(shell).toMatchObject({
      id: campaign.id,
      slug: "shell-crown",
      name: "Shell Crown",
      genre: "Dark fantasy",
      worldYear: 12,
    });
    expect(shell.theme).toEqual(campaign.theme);
    expect("description" in shell).toBe(false);
    expect("storySoFar" in shell).toBe(false);
  });
});

describe("campaign update and world time", () => {
  it("clears nullable metadata and preserves omitted fields", async () => {
    const db = testDb.handle.db;
    const campaign = await createCampaign(db, {
      name: "Update Crown",
      system: "D&D",
      genre: "Dark fantasy",
      tone: "Melancholic",
      premise: "A premise.",
      description: "A description.",
      worldYear: 12,
      worldDateLabel: "First Frost",
      worldTimeOfDay: "dawn",
    });
    await updateCampaign(db, { campaign: campaign.id, storySoFar: "A recap." });

    const cleared = await updateCampaign(db, {
      campaign: campaign.id,
      system: "",
      genre: "",
      tone: "",
      premise: null,
      description: null,
      storySoFar: null,
      worldDateLabel: "",
      worldTimeOfDay: "",
    });
    expect(cleared).toMatchObject({
      name: "Update Crown",
      system: null,
      genre: null,
      tone: null,
      premise: null,
      description: null,
      storySoFar: null,
      worldYear: 12,
      worldDateLabel: null,
      worldTimeOfDay: null,
    });

    const renamed = await updateCampaign(db, { campaign: campaign.id, name: "Renamed Crown" });
    expect(renamed).toMatchObject({ name: "Renamed Crown", worldYear: 12 });
  });

  it("requires a world-time field and updates only the fields that were provided", async () => {
    const db = testDb.handle.db;
    const campaign = await createCampaign(db, {
      name: "Time Crown",
      worldYear: 12,
      worldDateLabel: "First Frost",
      worldTimeOfDay: "dawn",
    });
    await expect(setWorldTime(db, { campaign: campaign.id })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });

    const labelOnly = await setWorldTime(db, {
      campaign: campaign.id,
      worldDateLabel: "Long Night",
    });
    expect(labelOnly).toMatchObject({
      worldYear: 12,
      worldDateLabel: "Long Night",
      worldTimeOfDay: "dawn",
    });

    const yearOnly = await setWorldTime(db, { campaign: campaign.id, worldYear: 13 });
    expect(yearOnly).toMatchObject({
      worldYear: 13,
      worldDateLabel: "Long Night",
      worldTimeOfDay: "dawn",
    });
  });

  it("generates a unique suffix for duplicate campaign names and caps list results", async () => {
    const db = testDb.handle.db;
    const first = await createCampaign(db, { name: "Same Crown" });
    const second = await createCampaign(db, { name: "Same Crown" });
    expect(first.slug).toBe("same-crown");
    expect(second.slug).toBe("same-crown-2");

    await db.insert(campaigns).values(
      Array.from({ length: 199 }, (_, index) => ({
        name: `Bulk Crown ${index}`,
        slug: `bulk-crown-${index}`,
        theme: DEFAULT_THEME,
      })),
    );
    const truncated: string[] = [];
    const list = await listCampaigns(db, truncated);
    expect(list).toHaveLength(200);
    expect(truncated).toContain("campaigns");
  });
});
