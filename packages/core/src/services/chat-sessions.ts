import { eq } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { campaignChatSessions } from "../db/schema.js";

export interface CampaignChatSession {
  campaignId: string;
  opencodeSessionId: string;
  createdAt: Date;
  updatedAt: Date;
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
