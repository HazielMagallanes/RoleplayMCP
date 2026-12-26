import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  campaigns,
  createCampaign,
  getCampaignChatSession,
  getCampaignChatSessionByOpenCodeSessionId,
  listCampaignChatSessionLinks,
  saveCampaignChatSession,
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

describe("campaign chat sessions", () => {
  it("stores one OpenCode session per campaign, updates it, and cascades with the campaign", async () => {
    const db = testDb.handle.db;
    const campaign = await createCampaign(db, { name: "Chat Crown" });
    expect(await getCampaignChatSession(db, campaign.id)).toBeUndefined();

    const saved = await saveCampaignChatSession(db, campaign.id, "ses_first");
    expect(saved).toMatchObject({
      campaignId: campaign.id,
      opencodeSessionId: "ses_first",
    });
    expect(await getCampaignChatSession(db, campaign.id)).toMatchObject({
      opencodeSessionId: "ses_first",
    });

    const updated = await saveCampaignChatSession(db, campaign.id, "ses_second");
    expect(updated).toMatchObject({
      campaignId: campaign.id,
      opencodeSessionId: "ses_second",
    });
    expect((await getCampaignChatSession(db, campaign.id))?.opencodeSessionId).toBe("ses_second");

    await db.delete(campaigns).where(eq(campaigns.id, campaign.id));
    expect(await getCampaignChatSession(db, campaign.id)).toBeUndefined();
  });

  it("looks up sessions by OpenCode id, joins campaign labels and rejects duplicates", async () => {
    const db = testDb.handle.db;
    const first = await createCampaign(db, { name: "First Chat" });
    const second = await createCampaign(db, { name: "Second Chat" });
    expect(await getCampaignChatSessionByOpenCodeSessionId(db, "ses_missing")).toBeUndefined();
    expect(await listCampaignChatSessionLinks(db)).toEqual([]);

    await saveCampaignChatSession(db, first.id, "ses_shared");
    expect(await getCampaignChatSessionByOpenCodeSessionId(db, "ses_shared")).toMatchObject({
      campaignId: first.id,
      opencodeSessionId: "ses_shared",
    });
    await saveCampaignChatSession(db, second.id, "ses_second");
    expect(await listCampaignChatSessionLinks(db)).toEqual(
      expect.arrayContaining([
        {
          campaignId: first.id,
          campaignSlug: first.slug,
          campaignName: "First Chat",
          opencodeSessionId: "ses_shared",
        },
        {
          campaignId: second.id,
          campaignSlug: second.slug,
          campaignName: "Second Chat",
          opencodeSessionId: "ses_second",
        },
      ]),
    );
    expect(await listCampaignChatSessionLinks(db)).toHaveLength(2);

    await expect(saveCampaignChatSession(db, second.id, "ses_shared")).rejects.toThrow();
    expect(await getCampaignChatSession(db, second.id)).toMatchObject({
      opencodeSessionId: "ses_second",
    });
  });
});
