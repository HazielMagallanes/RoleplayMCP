import { eq } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { campaignChatSessions, campaigns } from "../db/schema.js";

export interface CampaignChatSession {
  campaignId: string;
  opencodeSessionId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CampaignChatSessionLink {
  campaignId: string;
  campaignSlug: string;
  campaignName: string;
  opencodeSessionId: string;
}

export async function getCampaignChatSession(
  db: Database,
  campaignId: string,
): Promise<CampaignChatSession | undefined> {
  const [row] = await db
    .select()
    .from(campaignChatSessions)
    .where(eq(campaignChatSessions.campaignId, campaignId))
    .limit(1);
  return row;
}

export async function getCampaignChatSessionByOpenCodeSessionId(
  db: Database,
  opencodeSessionId: string,
): Promise<CampaignChatSession | undefined> {
  const [row] = await db
    .select()
    .from(campaignChatSessions)
    .where(eq(campaignChatSessions.opencodeSessionId, opencodeSessionId))
    .limit(1);
  return row;
}

export async function listCampaignChatSessionLinks(
  db: Database,
): Promise<CampaignChatSessionLink[]> {
  return db
    .select({
      campaignId: campaignChatSessions.campaignId,
      campaignSlug: campaigns.slug,
      campaignName: campaigns.name,
      opencodeSessionId: campaignChatSessions.opencodeSessionId,
    })
    .from(campaignChatSessions)
    .innerJoin(campaigns, eq(campaignChatSessions.campaignId, campaigns.id));
}

export async function saveCampaignChatSession(
  db: Database,
  campaignId: string,
  opencodeSessionId: string,
): Promise<CampaignChatSession> {
  const now = new Date();
  const [row] = await db
    .insert(campaignChatSessions)
    .values({ campaignId, opencodeSessionId, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: campaignChatSessions.campaignId,
      set: { opencodeSessionId, updatedAt: now },
    })
    .returning();
  return row!;
}
