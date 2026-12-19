import type { Candidate } from "./errors.js";
import { ambiguous, notFound } from "./errors.js";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { Executor } from "./db/client.js";
import { campaigns, characters, factions, items, skills } from "./db/schema.js";
import { isUuid } from "./utils.js";

export interface ResolvedEntity {
  id: string;
  name: string;
}

export type ResolvedCampaign = Pick<typeof campaigns.$inferSelect, "id" | "name" | "slug">;
export type ResolvedCampaignRecord = typeof campaigns.$inferSelect;
export type ResolvedCampaignShell = Pick<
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
  | "theme"
>;

const campaignRefColumns = {
  id: campaigns.id,
  name: campaigns.name,
  slug: campaigns.slug,
};

export async function resolveCampaign(
  db: Executor,
  ref?: string,
  defaultRef?: string,
): Promise<ResolvedCampaign> {
  const requested = ref?.trim() || defaultRef?.trim();
  if (requested) {
    if (isUuid(requested)) {
      const [byId] = await db
        .select(campaignRefColumns)
        .from(campaigns)
        .where(eq(campaigns.id, requested))
        .limit(1);
      if (byId) return byId;
    }
    const needle = requested.toLowerCase();
    const matches = await db
      .select(campaignRefColumns)
      .from(campaigns)
      .where(
        or(sql`lower(${campaigns.slug}) = ${needle}`, sql`lower(${campaigns.name}) = ${needle}`),
      );
    if (matches.length === 1) return matches[0]!;
    if (matches.length > 1) {
      throw ambiguous(
        "campaign",
        requested,
        matches.map((row) => ({ id: row.id, name: `${row.name} (${row.slug})` })),
      );
    }
    throw notFound("Campaign", requested);
  }

  const rows = await db.select(campaignRefColumns).from(campaigns);
  if (rows.length === 0) {
    throw notFound("Campaign", "the active campaign");
  }
  if (rows.length === 1) return rows[0]!;
  throw ambiguous(
    "campaign",
    "the active campaign",
    rows.map((row) => ({ id: row.id, name: `${row.name} (${row.slug})` })),
  );
}

export async function resolveCampaignRecord(
  db: Executor,
  ref?: string,
  defaultRef?: string,
): Promise<ResolvedCampaignRecord> {
  const resolved = await resolveCampaign(db, ref, defaultRef);
  const [row] = await db.select().from(campaigns).where(eq(campaigns.id, resolved.id)).limit(1);
  if (!row) throw notFound("Campaign", resolved.id);
  return row;
}

export async function resolveCampaignShell(
  db: Executor,
  ref?: string,
  defaultRef?: string,
): Promise<ResolvedCampaignShell> {
  const resolved = await resolveCampaign(db, ref, defaultRef);
  const [row] = await db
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
      theme: campaigns.theme,
    })
    .from(campaigns)
    .where(eq(campaigns.id, resolved.id))
    .limit(1);
  if (!row) throw notFound("Campaign", resolved.id);
  return row;
}

function candidatesFor(rows: { id: string; name: string }[]): Candidate[] {
  return rows.map((row) => ({ id: row.id, name: row.name }));
}

function uniqueRefs(refs: string[]): string[] {
  return [...new Set(refs.map((ref) => ref.trim()).filter(Boolean))];
}

/**
 * Resolve several character references in one query. Used by turn/event writes
 * where resolving each participant separately would multiply round trips.
 */
export async function resolveCharacters(
  db: Executor,
  campaignId: string,
  refs: string[],
): Promise<ResolvedEntity[]> {
  const requested = uniqueRefs(refs);
  if (requested.length === 0) return [];
  const ids = requested.filter(isUuid);
  const names = requested.filter((ref) => !isUuid(ref)).map((ref) => ref.toLowerCase());
  const conditions = [];
  if (ids.length > 0) conditions.push(inArray(characters.id, ids));
  if (names.length > 0) {
    conditions.push(inArray(sql`lower(${characters.name})`, names));
    conditions.push(
      sql`exists (
        select 1 from jsonb_array_elements_text(${characters.aliases}) as alias(value)
        where ${inArray(sql`lower(alias.value)`, names)}
      )`,
    );
  }
  const rows = await db
    .select({ id: characters.id, name: characters.name, aliases: characters.aliases })
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), or(...conditions)));

  const byId = new Map(rows.map((row) => [row.id, { id: row.id, name: row.name }]));
  const byName = new Map<string, ResolvedEntity[]>();
  for (const row of rows) {
    for (const candidate of [row.name, ...row.aliases]) {
      const key = candidate.toLowerCase();
      const matches = byName.get(key) ?? [];
      if (!matches.some((match) => match.id === row.id)) {
        matches.push({ id: row.id, name: row.name });
      }
      byName.set(key, matches);
    }
  }

  return requested.map((ref) => {
    if (isUuid(ref)) {
      const byIdMatch = byId.get(ref);
      if (byIdMatch) return byIdMatch;
    }
    const matches = byName.get(ref.toLowerCase()) ?? [];
    if (matches.length === 1) return matches[0]!;
    if (matches.length > 1) throw ambiguous("character", ref, candidatesFor(matches));
    throw notFound("Character", ref);
  });
}

/** Resolve several faction references in one query. */
export async function resolveFactions(
  db: Executor,
  campaignId: string,
  refs: string[],
): Promise<ResolvedEntity[]> {
  const requested = uniqueRefs(refs);
  if (requested.length === 0) return [];
  const ids = requested.filter(isUuid);
  const names = requested.filter((ref) => !isUuid(ref)).map((ref) => ref.toLowerCase());
  const conditions = [];
  if (ids.length > 0) conditions.push(inArray(factions.id, ids));
  if (names.length > 0) conditions.push(inArray(sql`lower(${factions.name})`, names));
  const rows = await db
    .select({ id: factions.id, name: factions.name })
    .from(factions)
    .where(and(eq(factions.campaignId, campaignId), or(...conditions)));

  const byId = new Map(rows.map((row) => [row.id, { id: row.id, name: row.name }]));
  const byName = new Map<string, ResolvedEntity[]>();
  for (const row of rows) {
    const key = row.name.toLowerCase();
    const matches = byName.get(key) ?? [];
    matches.push({ id: row.id, name: row.name });
    byName.set(key, matches);
  }

  return requested.map((ref) => {
    if (isUuid(ref)) {
      const byIdMatch = byId.get(ref);
      if (byIdMatch) return byIdMatch;
    }
    const matches = byName.get(ref.toLowerCase()) ?? [];
    if (matches.length === 1) return matches[0]!;
    if (matches.length > 1) throw ambiguous("Faction", ref, candidatesFor(matches));
    throw notFound("Faction", ref);
  });
}

export async function resolveCharacter(
  db: Executor,
  campaignId: string,
  rawRef: string,
): Promise<ResolvedEntity> {
  const ref = rawRef.trim();
  if (isUuid(ref)) {
    const [byId] = await db
      .select({ id: characters.id, name: characters.name })
      .from(characters)
      .where(and(eq(characters.campaignId, campaignId), eq(characters.id, ref)))
      .limit(1);
    if (byId) return byId;
  }
  const needle = ref.toLowerCase();
  const matches = await db
    .select({ id: characters.id, name: characters.name })
    .from(characters)
    .where(
      and(
        eq(characters.campaignId, campaignId),
        or(
          sql`lower(${characters.name}) = ${needle}`,
          sql`exists (
            select 1 from jsonb_array_elements_text(${characters.aliases}) as alias(value)
            where lower(alias.value) = ${needle}
          )`,
        ),
      ),
    );
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) throw ambiguous("character", ref, candidatesFor(matches));
  throw notFound("Character", ref);
}

export async function resolveCharacterRecord(
  db: Executor,
  campaignId: string,
  rawRef: string,
): Promise<typeof characters.$inferSelect> {
  const ref = rawRef.trim();
  if (isUuid(ref)) {
    const [byId] = await db
      .select()
      .from(characters)
      .where(and(eq(characters.campaignId, campaignId), eq(characters.id, ref)))
      .limit(1);
    if (byId) return byId;
  }
  const needle = ref.toLowerCase();
  const matches = await db
    .select()
    .from(characters)
    .where(
      and(
        eq(characters.campaignId, campaignId),
        or(
          sql`lower(${characters.name}) = ${needle}`,
          sql`exists (
            select 1 from jsonb_array_elements_text(${characters.aliases}) as alias(value)
            where lower(alias.value) = ${needle}
          )`,
        ),
      ),
    );
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) throw ambiguous("character", ref, candidatesFor(matches));
  throw notFound("Character", ref);
}

async function resolveSimple(
  db: Executor,
  campaignId: string,
  rawRef: string,
  table: typeof factions | typeof skills | typeof items,
  label: string,
): Promise<ResolvedEntity> {
  const ref = rawRef.trim();
  if (isUuid(ref)) {
    const [byId] = await db
      .select({ id: table.id, name: table.name })
      .from(table)
      .where(and(eq(table.campaignId, campaignId), eq(table.id, ref)))
      .limit(1);
    if (byId) return byId;
  }
  const needle = ref.toLowerCase();
  const matches = await db
    .select({ id: table.id, name: table.name })
    .from(table)
    .where(and(eq(table.campaignId, campaignId), sql`lower(${table.name}) = ${needle}`));
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) throw ambiguous(label, ref, candidatesFor(matches));
  throw notFound(label, ref);
}

export function resolveFaction(
  db: Executor,
  campaignId: string,
  ref: string,
): Promise<ResolvedEntity> {
  return resolveSimple(db, campaignId, ref, factions, "Faction");
}

export async function resolveFactionRecord(
  db: Executor,
  campaignId: string,
  rawRef: string,
): Promise<typeof factions.$inferSelect> {
  const ref = rawRef.trim();
  if (isUuid(ref)) {
    const [byId] = await db
      .select()
      .from(factions)
      .where(and(eq(factions.campaignId, campaignId), eq(factions.id, ref)))
      .limit(1);
    if (byId) return byId;
  }
  const needle = ref.toLowerCase();
  const matches = await db
    .select()
    .from(factions)
    .where(and(eq(factions.campaignId, campaignId), sql`lower(${factions.name}) = ${needle}`));
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) throw ambiguous("Faction", ref, candidatesFor(matches));
  throw notFound("Faction", ref);
}

export function resolveSkill(
  db: Executor,
  campaignId: string,
  ref: string,
): Promise<ResolvedEntity> {
  return resolveSimple(db, campaignId, ref, skills, "Skill");
}

export function resolveItem(
  db: Executor,
  campaignId: string,
  ref: string,
): Promise<ResolvedEntity> {
  return resolveSimple(db, campaignId, ref, items, "Item");
}
