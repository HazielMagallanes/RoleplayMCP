import { eq, sql } from "drizzle-orm";
import type { Transaction } from "./client.js";
import { campaigns } from "./schema.js";
import { notFound } from "../errors.js";

/**
 * Serialize mutations that change campaign-owned state. The row lock is held
 * until the transaction commits, so read-modify-write deltas from concurrent
 * turns and domain tools cannot overwrite each other.
 */
export async function lockCampaign(tx: Transaction, campaignId: string): Promise<void> {
  const [row] = await tx
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(eq(campaigns.id, campaignId))
    .for("update")
    .limit(1);
  if (!row) throw notFound("Campaign", campaignId);
}

/**
 * Serialize entity image assignment, removal and unreferenced-prune checks.
 * Media quota inserts use their own advisory lock; this one protects the
 * reference graph around a media row.
 */
export async function lockMediaReferences(tx: Transaction): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('roleplay_media_references'))`);
}
