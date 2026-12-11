import {
  worldSectionInputSchema,
  type WorldSection,
  type WorldSectionInput,
} from "@roleplay/contracts";
import { and, asc, eq, max } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { lockCampaign } from "../db/locks.js";
import { worldSections } from "../db/schema.js";
import { badRequest, conflict, notFound } from "../errors.js";
import { resolveCampaign } from "../resolvers.js";
import { capRows, isUniqueViolation, normalizeKey, toIso } from "../utils.js";

function mapWorldSection(row: typeof worldSections.$inferSelect): WorldSection {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    icon: row.icon,
    content: row.content,
    sortOrder: row.sortOrder,
    updatedAt: toIso(row.updatedAt) ?? new Date(0).toISOString(),
  };
}

export async function listWorldSectionsForCampaign(
  db: Database,
  campaignId: string,
  limit = 200,
  truncated: string[] = [],
): Promise<WorldSection[]> {
  const bounded = Math.min(Math.max(limit, 1), 200);
  const rows = await db
    .select()
    .from(worldSections)
    .where(eq(worldSections.campaignId, campaignId))
    .orderBy(asc(worldSections.sortOrder), asc(worldSections.title))
    .limit(bounded + 1);
  return capRows(rows, bounded, "worldSections", truncated).map(mapWorldSection);
}

export async function listWorldSections(
  db: Database,
  campaignRef?: string,
  defaultRef?: string,
  limit = 200,
  truncated: string[] = [],
): Promise<WorldSection[]> {
  const campaign = await resolveCampaign(db, campaignRef, defaultRef);
  return listWorldSectionsForCampaign(db, campaign.id, limit, truncated);
}

export async function setWorldSection(
  db: Database,
  input: WorldSectionInput,
  defaultRef?: string,
): Promise<WorldSection> {
  const parsed = worldSectionInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);

  return db.transaction(async (tx) => {
    // World sections are turn-managed state; serialize with turn commits and
    // other absolute world/time setters.
    await lockCampaign(tx, campaign.id);

    if (parsed.id) {
      const [existing] = await tx
        .select()
        .from(worldSections)
        .where(and(eq(worldSections.campaignId, campaign.id), eq(worldSections.id, parsed.id)))
        .limit(1);
      if (!existing) throw notFound("World section", parsed.id);
      const nextKey = parsed.key ? normalizeKey(parsed.key) : existing.key;
      if (!nextKey) throw badRequest("World section needs a usable key or title.");
      let row: typeof worldSections.$inferSelect | undefined;
      try {
        [row] = await tx
          .update(worldSections)
          .set({
            ...(parsed.key ? { key: nextKey } : {}),
            title: parsed.title,
            ...(parsed.icon !== undefined ? { icon: parsed.icon } : {}),
            content: parsed.content,
            ...(parsed.sortOrder !== undefined ? { sortOrder: parsed.sortOrder } : {}),
            updatedAt: new Date(),
          })
          .where(eq(worldSections.id, parsed.id))
          .returning();
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw conflict(`A world section with key "${nextKey}" already exists.`);
        }
        throw error;
      }
      if (!row) throw notFound("World section", parsed.id);
      return mapWorldSection(row);
    }

    const key = normalizeKey(parsed.key ?? parsed.title);
    if (!key) throw badRequest("World section needs a usable key or title.");

    const [existing] = await tx
      .select()
      .from(worldSections)
      .where(and(eq(worldSections.campaignId, campaign.id), eq(worldSections.key, key)))
      .limit(1);
    const [maxRow] = await tx
      .select({ value: max(worldSections.sortOrder) })
      .from(worldSections)
      .where(eq(worldSections.campaignId, campaign.id));

    const sortOrder =
      parsed.sortOrder ?? (existing ? existing.sortOrder : (maxRow?.value ?? -1) + 1);
    const [row] = await tx
      .insert(worldSections)
      .values({
        campaignId: campaign.id,
        key,
        title: parsed.title,
        icon: parsed.icon ?? null,
        content: parsed.content,
        sortOrder,
      })
      .onConflictDoUpdate({
        target: [worldSections.campaignId, worldSections.key],
        set: {
          title: parsed.title,
          ...(parsed.icon !== undefined ? { icon: parsed.icon } : {}),
          content: parsed.content,
          sortOrder,
          updatedAt: new Date(),
        },
      })
      .returning();
    if (!row) throw badRequest("World section could not be saved.");
    return mapWorldSection(row);
  });
}
