import {
  campaignCreateInputSchema,
  campaignSettingsInputSchema,
  campaignUpdateInputSchema,
  type CampaignCreateInput,
  type CampaignDetail,
  type CampaignSettingsInput,
  type CampaignShell,
  type CampaignSummary,
  type CampaignUpdateInput,
  type ThemeInput,
  type WorldTimeSetInput,
  worldTimeSetInputSchema,
} from "@roleplay/contracts";
import { and, asc, count, eq, not, sql } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { lockCampaign } from "../db/locks.js";
import { campaigns, characters, events, factions, items, skills } from "../db/schema.js";
import { badRequest, conflict, notFound } from "../errors.js";
import {
  resolveCampaign,
  resolveCampaignRecord,
  resolveCampaignShell,
  type ResolvedCampaignShell,
} from "../resolvers.js";
import { buildTheme } from "../theme.js";
import { capRows, slugForCampaign, isUniqueViolation, toIso } from "../utils.js";

export type { CampaignDetail };

type CampaignSummaryRow = Pick<
  typeof campaigns.$inferSelect,
  | "id"
  | "slug"
  | "name"
  | "system"
  | "genre"
  | "tone"
  | "premise"
  | "worldYear"
  | "worldDateLabel"
  | "worldTimeOfDay"
  | "autoImagesEnabled"
  | "allowAnyImageHost"
  | "lastPlayedAt"
  | "updatedAt"
>;

function mapSummary(row: CampaignSummaryRow): CampaignSummary {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    system: row.system,
    genre: row.genre,
    tone: row.tone,
    premise: row.premise,
    worldYear: row.worldYear,
    worldDateLabel: row.worldDateLabel,
    worldTimeOfDay: row.worldTimeOfDay,
    autoImagesEnabled: row.autoImagesEnabled,
    allowAnyImageHost: row.allowAnyImageHost,
    lastPlayedAt: toIso(row.lastPlayedAt),
    updatedAt: toIso(row.updatedAt) ?? new Date(0).toISOString(),
  };
}

export function toCampaignDetail(row: typeof campaigns.$inferSelect): CampaignDetail {
  return {
    ...mapSummary(row),
    theme: row.theme,
    description: row.description,
    storySoFar: row.storySoFar,
  };
}

export function toCampaignShell(row: ResolvedCampaignShell): CampaignShell {
  return {
    ...mapSummary(row),
    theme: row.theme,
  };
}

export async function getCampaignShell(
  db: Database,
  campaignRef?: string,
  defaultRef?: string,
): Promise<CampaignShell> {
  return toCampaignShell(await resolveCampaignShell(db, campaignRef, defaultRef));
}

async function uniqueSlug(db: Database, desired: string): Promise<string> {
  const base = slugForCampaign(desired);
  let candidate = base;
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const [existing] = await db
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(eq(campaigns.slug, candidate))
      .limit(1);
    if (!existing) return candidate;
    candidate = `${base}-${suffix}`;
  }
  throw badRequest("Could not create a unique campaign slug.");
}

export async function createCampaign(
  db: Database,
  input: CampaignCreateInput,
): Promise<CampaignDetail> {
  const parsed = campaignCreateInputSchema.parse(input);
  const theme = buildTheme(parsed.theme);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const slug = await uniqueSlug(db, parsed.slug ?? parsed.name);
    try {
      const [row] = await db
        .insert(campaigns)
        .values({
          name: parsed.name,
          slug,
          system: parsed.system ?? null,
          genre: parsed.genre ?? null,
          tone: parsed.tone ?? null,
          premise: parsed.premise ?? null,
          description: parsed.description ?? null,
          worldYear: parsed.worldYear ?? null,
          worldDateLabel: parsed.worldDateLabel ?? null,
          worldTimeOfDay: parsed.worldTimeOfDay ?? null,
          theme,
          autoImagesEnabled: parsed.autoImagesEnabled,
        })
        .returning();
      if (!row) throw badRequest("Campaign could not be created.");
      return toCampaignDetail(row);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      if (attempt === 2) throw conflict("A campaign with that slug already exists.");
    }
  }
  throw conflict("A campaign with that slug already exists.");
}

export async function getCampaignDetail(
  db: Database,
  campaignRef?: string,
  defaultRef?: string,
): Promise<CampaignDetail> {
  return toCampaignDetail(await resolveCampaignRecord(db, campaignRef, defaultRef));
}

export async function listCampaigns(
  db: Database,
  truncated: string[] = [],
): Promise<CampaignSummary[]> {
  const rows = await db
    .select({
      id: campaigns.id,
      slug: campaigns.slug,
      name: campaigns.name,
      system: campaigns.system,
      genre: campaigns.genre,
      tone: campaigns.tone,
      premise: campaigns.premise,
      worldYear: campaigns.worldYear,
      worldDateLabel: campaigns.worldDateLabel,
      worldTimeOfDay: campaigns.worldTimeOfDay,
      autoImagesEnabled: campaigns.autoImagesEnabled,
      allowAnyImageHost: campaigns.allowAnyImageHost,
      lastPlayedAt: campaigns.lastPlayedAt,
      updatedAt: campaigns.updatedAt,
    })
    .from(campaigns)
    .orderBy(
      sql`${campaigns.lastPlayedAt} desc nulls last`,
      sql`${campaigns.updatedAt} desc nulls last`,
      asc(campaigns.name),
    )
    .limit(201);
  return capRows(rows, 200, "campaigns", truncated).map(mapSummary);
}

export async function updateCampaign(
  db: Database,
  input: CampaignUpdateInput,
  defaultRef?: string,
): Promise<CampaignDetail> {
  const parsed = campaignUpdateInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);

  const update: Partial<typeof campaigns.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (parsed.name !== undefined) update.name = parsed.name;
  if (parsed.system !== undefined) update.system = parsed.system || null;
  if (parsed.genre !== undefined) update.genre = parsed.genre || null;
  if (parsed.tone !== undefined) update.tone = parsed.tone || null;
  if (parsed.premise !== undefined) update.premise = parsed.premise ?? null;
  if (parsed.description !== undefined) update.description = parsed.description ?? null;
  if (parsed.storySoFar !== undefined) update.storySoFar = parsed.storySoFar ?? null;
  if (parsed.worldYear !== undefined) update.worldYear = parsed.worldYear;
  if (parsed.worldDateLabel !== undefined) update.worldDateLabel = parsed.worldDateLabel || null;
  if (parsed.worldTimeOfDay !== undefined) update.worldTimeOfDay = parsed.worldTimeOfDay || null;

  const row = await db.transaction(async (tx) => {
    await lockCampaign(tx, campaign.id);
    const [updated] = await tx
      .update(campaigns)
      .set(update)
      .where(eq(campaigns.id, campaign.id))
      .returning();
    if (!updated) throw notFound("Campaign", campaign.id);
    return updated;
  });
  return toCampaignDetail(row);
}

/**
 * User-only campaign settings. The agent-facing campaign_update schema omits
 * these fields so an MCP caller cannot rewrite its own image-policy gate.
 */
export async function updateCampaignSettings(
  db: Database,
  input: CampaignSettingsInput,
  defaultRef?: string,
): Promise<CampaignDetail> {
  const parsed = campaignSettingsInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const update: Partial<typeof campaigns.$inferInsert> = { updatedAt: new Date() };
  if (parsed.autoImagesEnabled !== undefined) {
    update.autoImagesEnabled = parsed.autoImagesEnabled;
  }
  if (parsed.allowAnyImageHost !== undefined) {
    update.allowAnyImageHost = parsed.allowAnyImageHost;
  }
  const row = await db.transaction(async (tx) => {
    await lockCampaign(tx, campaign.id);
    const [updated] = await tx
      .update(campaigns)
      .set(update)
      .where(eq(campaigns.id, campaign.id))
      .returning();
    if (!updated) throw notFound("Campaign", campaign.id);
    return updated;
  });
  return toCampaignDetail(row);
}

export async function setWorldTime(
  db: Database,
  input: WorldTimeSetInput,
  defaultRef?: string,
): Promise<CampaignDetail> {
  const parsed = worldTimeSetInputSchema.parse(input);
  if (
    parsed.worldYear === undefined &&
    parsed.worldDateLabel === undefined &&
    parsed.worldTimeOfDay === undefined
  ) {
    throw badRequest("Provide at least one of worldYear, worldDateLabel or worldTimeOfDay.");
  }
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const update: Partial<typeof campaigns.$inferInsert> = { updatedAt: new Date() };
  if (parsed.worldYear !== undefined) update.worldYear = parsed.worldYear;
  if (parsed.worldDateLabel !== undefined) update.worldDateLabel = parsed.worldDateLabel;
  if (parsed.worldTimeOfDay !== undefined) update.worldTimeOfDay = parsed.worldTimeOfDay;
  const row = await db.transaction(async (tx) => {
    await lockCampaign(tx, campaign.id);
    const [updated] = await tx
      .update(campaigns)
      .set(update)
      .where(eq(campaigns.id, campaign.id))
      .returning();
    if (!updated) throw notFound("Campaign", campaign.id);
    return updated;
  });
  return toCampaignDetail(row);
}

export async function setCampaignTheme(
  db: Database,
  input: { campaign?: string; theme: ThemeInput },
  defaultRef?: string,
): Promise<CampaignDetail> {
  const campaign = await resolveCampaign(db, input.campaign, defaultRef);
  const row = await db.transaction(async (tx) => {
    // Partial palettes are read-modify-write; serialize them with every other
    // campaign-owned mutation so concurrent PATCHes cannot drop each other.
    await lockCampaign(tx, campaign.id);
    const [existing] = await tx
      .select({ theme: campaigns.theme })
      .from(campaigns)
      .where(eq(campaigns.id, campaign.id))
      .limit(1);
    if (!existing) throw notFound("Campaign", campaign.id);
    const theme = buildTheme(input.theme, existing.theme);
    const [updated] = await tx
      .update(campaigns)
      .set({ theme, updatedAt: new Date() })
      .where(eq(campaigns.id, campaign.id))
      .returning();
    if (!updated) throw notFound("Campaign", campaign.id);
    return updated;
  });
  return toCampaignDetail(row);
}

export async function campaignCounts(db: Database, campaignId: string) {
  const [[characterCount], [eventCount], [factionCount], [itemCount], [skillCount]] =
    await Promise.all([
      db.select({ value: count() }).from(characters).where(eq(characters.campaignId, campaignId)),
      db
        .select({ value: count() })
        .from(events)
        .where(and(eq(events.campaignId, campaignId), not(eq(events.kind, "turn")))),
      db.select({ value: count() }).from(factions).where(eq(factions.campaignId, campaignId)),
      db.select({ value: count() }).from(items).where(eq(items.campaignId, campaignId)),
      db.select({ value: count() }).from(skills).where(eq(skills.campaignId, campaignId)),
    ]);
  return {
    characters: characterCount?.value ?? 0,
    events: eventCount?.value ?? 0,
    factions: factionCount?.value ?? 0,
    items: itemCount?.value ?? 0,
    skills: skillCount?.value ?? 0,
  };
}
