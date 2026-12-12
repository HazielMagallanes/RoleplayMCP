import {
  factionCreateInputSchema,
  factionMemberSetInputSchema,
  factionRelationSetInputSchema,
  factionReputationSetInputSchema,
  factionUpdateInputSchema,
  type EventRecord,
  type FactionCreateInput,
  type FactionDetail,
  type FactionMember,
  type FactionRelation,
  type FactionReputation,
  type FactionSummary,
  type FactionUpdateInput,
  type FactionMemberSetInput,
  type FactionPage,
  type FactionRelationSetInput,
  type FactionReputationSetInput,
} from "@roleplay/contracts";
import { and, asc, count, desc, eq, gt, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Database } from "../db/client.js";
import { lockCampaign } from "../db/locks.js";
import {
  characters,
  factionMembers,
  factionRelations,
  factionReputation,
  factions,
  media,
} from "../db/schema.js";
import { badRequest, notFound } from "../errors.js";
import { mediaUrl } from "../media/urls.js";
import {
  resolveCampaign,
  resolveCharacter,
  resolveFaction,
  resolveFactionRecord,
} from "../resolvers.js";
import { listEvents } from "./events.js";
import { toImageAttribution } from "./media.js";
import {
  decodeKeysetCursor,
  encodeKeysetCursor,
  capRows,
  containsPattern,
  isUuid,
  toIso,
} from "../utils.js";

export type FactionMemberView = FactionMember;
export type FactionRelationView = FactionRelation;
export type FactionReputationView = FactionReputation;
export type FactionSummaryView = FactionSummary;
export type FactionDetailView = FactionDetail;

function summaryText(description: string | null): string | null {
  if (!description) return null;
  return description.length > 240 ? `${description.slice(0, 237)}...` : description;
}

async function defaultPcId(db: Database, campaignId: string): Promise<string | null> {
  const [pc] = await db
    .select({ id: characters.id })
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), eq(characters.role, "pc")))
    .orderBy(asc(characters.createdAt))
    .limit(1);
  return pc?.id ?? null;
}

async function factionBaseView(
  db: Database,
  campaignId: string,
  row: typeof factions.$inferSelect,
  pcId: string | null,
): Promise<FactionSummaryView> {
  let standing: number | null = null;
  if (pcId) {
    const [reputation] = await db
      .select({ standing: factionReputation.standing })
      .from(factionReputation)
      .where(and(eq(factionReputation.factionId, row.id), eq(factionReputation.characterId, pcId)))
      .limit(1);
    standing = reputation?.standing ?? null;
  }
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    influence: row.influence,
    icon: row.icon,
    summary: summaryText(row.description),
    imageUrl: mediaUrl(row.imageId, "card"),
    standing,
    // Filled from the already-loaded member list by getFactionById.
    memberCount: 0,
    updatedAt: toIso(row.updatedAt) ?? new Date(0).toISOString(),
  };
}

export async function createFaction(
  db: Database,
  input: FactionCreateInput,
  defaultRef?: string,
): Promise<FactionDetailView> {
  const parsed = factionCreateInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const [row] = await db
    .insert(factions)
    .values({
      campaignId: campaign.id,
      name: parsed.name,
      description: parsed.description ?? null,
      ideology: parsed.ideology ?? null,
      goals: parsed.goals ?? null,
      currentAgenda: parsed.currentAgenda ?? null,
      resources: parsed.resources ?? null,
      headquarters: parsed.headquarters ?? null,
      status: parsed.status,
      influence: parsed.influence,
      icon: parsed.icon,
      tags: parsed.tags,
      importance: parsed.importance,
    })
    .returning();
  if (!row) throw badRequest("Faction could not be created.");
  return getFactionById(db, campaign.id, row.id);
}

export async function updateFaction(
  db: Database,
  input: FactionUpdateInput,
  defaultRef?: string,
): Promise<FactionDetailView> {
  const parsed = factionUpdateInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const faction = await resolveFaction(db, campaign.id, parsed.faction);
  const row = await db.transaction(async (tx) => {
    await lockCampaign(tx, campaign.id);
    const [updated] = await tx
      .update(factions)
      .set({
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.description !== undefined ? { description: parsed.description } : {}),
        ...(parsed.ideology !== undefined ? { ideology: parsed.ideology } : {}),
        ...(parsed.goals !== undefined ? { goals: parsed.goals } : {}),
        ...(parsed.currentAgenda !== undefined ? { currentAgenda: parsed.currentAgenda } : {}),
        ...(parsed.resources !== undefined ? { resources: parsed.resources } : {}),
        ...(parsed.headquarters !== undefined ? { headquarters: parsed.headquarters } : {}),
        ...(parsed.status !== undefined ? { status: parsed.status } : {}),
        ...(parsed.influence !== undefined ? { influence: parsed.influence } : {}),
        ...(parsed.icon !== undefined ? { icon: parsed.icon } : {}),
        ...(parsed.tags !== undefined ? { tags: parsed.tags } : {}),
        ...(parsed.importance !== undefined ? { importance: parsed.importance } : {}),
        updatedAt: new Date(),
      })
      .where(eq(factions.id, faction.id))
      .returning();
    if (!updated) throw notFound("Faction", parsed.faction);
    return updated;
  });
  return getFactionById(db, campaign.id, row.id);
}

export interface FactionListInput {
  campaign?: string;
  /** Internal fast path for callers that already resolved the campaign. */
  campaignId?: string;
  q?: string;
  status?: string;
  limit?: number;
  cursor?: string;
  sort?: "name" | "importance";
}

interface FactionImportanceCursor {
  importance: number;
  influence: number;
  name: string;
  id: string;
}

function encodeImportanceCursor(row: typeof factions.$inferSelect): string {
  return Buffer.from(
    JSON.stringify({
      importance: row.importance,
      influence: row.influence,
      name: row.name,
      id: row.id,
    }),
    "utf8",
  ).toString("base64url");
}

function decodeImportanceCursor(cursor: string): FactionImportanceCursor | null {
  if (cursor.length > 512) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      importance?: unknown;
      influence?: unknown;
      name?: unknown;
      id?: unknown;
    };
    if (
      typeof parsed.importance !== "number" ||
      !Number.isInteger(parsed.importance) ||
      typeof parsed.influence !== "number" ||
      !Number.isInteger(parsed.influence) ||
      typeof parsed.name !== "string" ||
      parsed.name.length > 200 ||
      typeof parsed.id !== "string" ||
      !isUuid(parsed.id)
    ) {
      return null;
    }
    return {
      importance: parsed.importance,
      influence: parsed.influence,
      name: parsed.name,
      id: parsed.id,
    };
  } catch {
    return null;
  }
}

export async function listFactionPage(
  db: Database,
  input: FactionListInput,
  defaultRef?: string,
): Promise<FactionPage> {
  const campaign = input.campaignId
    ? { id: input.campaignId }
    : await resolveCampaign(db, input.campaign, defaultRef);
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const conditions = [eq(factions.campaignId, campaign.id)];
  if (input.status?.trim()) {
    conditions.push(sql`lower(${factions.status}) = ${input.status.trim().toLowerCase()}`);
  }
  if (input.q?.trim()) {
    const needle = containsPattern(input.q.trim());
    conditions.push(
      or(
        ilike(factions.name, needle),
        ilike(factions.description, needle),
        ilike(factions.goals, needle),
      )!,
    );
  }
  const decodedCursor = input.cursor
    ? input.sort === "importance"
      ? decodeImportanceCursor(input.cursor)
      : decodeKeysetCursor(input.cursor)
    : null;
  if (input.cursor && !decodedCursor) throw badRequest("Invalid cursor.");
  const cursor = decodedCursor;
  if (cursor && input.sort !== "importance") {
    conditions.push(
      or(
        gt(factions.name, cursor.name),
        and(eq(factions.name, cursor.name), gt(factions.id, cursor.id)),
      )!,
    );
  }
  if (cursor && input.sort === "importance") {
    const importanceCursor = cursor as FactionImportanceCursor;
    conditions.push(
      or(
        lt(factions.importance, importanceCursor.importance),
        and(
          eq(factions.importance, importanceCursor.importance),
          lt(factions.influence, importanceCursor.influence),
        ),
        and(
          eq(factions.importance, importanceCursor.importance),
          eq(factions.influence, importanceCursor.influence),
          gt(factions.name, importanceCursor.name),
        ),
        and(
          eq(factions.importance, importanceCursor.importance),
          eq(factions.influence, importanceCursor.influence),
          eq(factions.name, importanceCursor.name),
          gt(factions.id, importanceCursor.id),
        ),
      )!,
    );
  }
  const order =
    input.sort === "importance"
      ? [desc(factions.importance), desc(factions.influence), asc(factions.name), asc(factions.id)]
      : [asc(factions.name), asc(factions.id)];
  const rows = await db
    .select()
    .from(factions)
    .where(and(...conditions))
    .orderBy(...order)
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const filtered = hasMore ? rows.slice(0, limit) : rows;
  const last = filtered.at(-1);
  if (filtered.length === 0) return { items: [], nextCursor: null };

  const ids = filtered.map((row) => row.id);
  const pcId = await defaultPcId(db, campaign.id);
  const [memberCounts, standings] = await Promise.all([
    db
      .select({ factionId: factionMembers.factionId, total: count() })
      .from(factionMembers)
      .where(and(inArray(factionMembers.factionId, ids), eq(factionMembers.status, "active")))
      .groupBy(factionMembers.factionId),
    pcId
      ? db
          .select({
            factionId: factionReputation.factionId,
            standing: factionReputation.standing,
          })
          .from(factionReputation)
          .where(
            and(inArray(factionReputation.factionId, ids), eq(factionReputation.characterId, pcId)),
          )
      : Promise.resolve([]),
  ]);
  const memberCountByFaction = new Map(memberCounts.map((entry) => [entry.factionId, entry.total]));
  const standingByFaction = new Map(standings.map((entry) => [entry.factionId, entry.standing]));

  return {
    items: filtered.map((row) => ({
      id: row.id,
      name: row.name,
      status: row.status,
      influence: row.influence,
      icon: row.icon,
      summary: summaryText(row.description),
      imageUrl: mediaUrl(row.imageId, "card"),
      standing: standingByFaction.get(row.id) ?? null,
      memberCount: memberCountByFaction.get(row.id) ?? 0,
      updatedAt: toIso(row.updatedAt) ?? new Date(0).toISOString(),
    })),
    nextCursor:
      hasMore && last
        ? input.sort === "importance"
          ? encodeImportanceCursor(last)
          : encodeKeysetCursor(last)
        : null,
  };
}

export async function getFactionById(
  db: Database,
  campaignId: string,
  factionId: string,
): Promise<FactionDetailView> {
  const row = await resolveFactionRecord(db, campaignId, factionId);
  const pcId = await defaultPcId(db, campaignId);
  const fromFaction = alias(factions, "from_faction");
  const toFaction = alias(factions, "to_faction");
  const [base, imageRows, members, relations, reputations, activeMemberRows] = await Promise.all([
    factionBaseView(db, campaignId, row, pcId),
    row.imageId
      ? db.select().from(media).where(eq(media.id, row.imageId)).limit(1)
      : Promise.resolve([]),
    db
      .select({
        characterId: characters.id,
        characterName: characters.name,
        rank: factionMembers.rank,
        status: factionMembers.status,
        notes: factionMembers.notes,
      })
      .from(factionMembers)
      .innerJoin(characters, eq(characters.id, factionMembers.characterId))
      .where(eq(factionMembers.factionId, row.id))
      .orderBy(asc(characters.name))
      .limit(501),
    db
      .select({
        id: factionRelations.id,
        fromFactionId: factionRelations.fromFactionId,
        fromName: fromFaction.name,
        toFactionId: factionRelations.toFactionId,
        toName: toFaction.name,
        kind: factionRelations.kind,
        affinity: factionRelations.affinity,
        notes: factionRelations.notes,
      })
      .from(factionRelations)
      .innerJoin(fromFaction, eq(fromFaction.id, factionRelations.fromFactionId))
      .innerJoin(toFaction, eq(toFaction.id, factionRelations.toFactionId))
      .where(
        and(
          eq(factionRelations.campaignId, campaignId),
          or(eq(factionRelations.fromFactionId, row.id), eq(factionRelations.toFactionId, row.id)),
        ),
      )
      .orderBy(asc(fromFaction.name), asc(toFaction.name))
      .limit(501),
    db
      .select({
        characterId: characters.id,
        characterName: characters.name,
        standing: factionReputation.standing,
        title: factionReputation.title,
        notes: factionReputation.notes,
      })
      .from(factionReputation)
      .innerJoin(characters, eq(characters.id, factionReputation.characterId))
      .where(eq(factionReputation.factionId, row.id))
      .orderBy(asc(characters.name))
      .limit(501),
    db
      .select({ total: count() })
      .from(factionMembers)
      .where(and(eq(factionMembers.factionId, row.id), eq(factionMembers.status, "active"))),
  ]);
  const imageRow = imageRows[0];
  const [activeMembers] = activeMemberRows;
  const truncated: string[] = [];
  const visibleMembers = capRows(members, 500, "members", truncated);
  const visibleRelations = capRows(relations, 500, "relations", truncated);
  const visibleReputations = capRows(reputations, 500, "reputations", truncated);

  return {
    ...base,
    memberCount: activeMembers?.total ?? 0,
    description: row.description,
    ideology: row.ideology,
    goals: row.goals,
    currentAgenda: row.currentAgenda,
    resources: row.resources,
    headquarters: row.headquarters,
    tags: row.tags,
    importance: row.importance,
    imageAttribution: toImageAttribution(imageRow),
    members: visibleMembers.map((member) => ({
      characterId: member.characterId,
      characterName: member.characterName,
      rank: member.rank,
      status: member.status,
      notes: member.notes,
    })),
    relations: visibleRelations.map((relation) => ({
      id: relation.id,
      fromFactionId: relation.fromFactionId,
      fromName: relation.fromName,
      toFactionId: relation.toFactionId,
      toName: relation.toName,
      kind: relation.kind,
      affinity: relation.affinity,
      notes: relation.notes,
    })),
    reputations: visibleReputations,
    ...(truncated.length > 0 ? { truncated } : {}),
  };
}

export async function getFactionEvents(
  db: Database,
  campaignId: string,
  factionId: string,
  limit = 10,
): Promise<EventRecord[]> {
  const page = await listEvents(db, {
    campaignId,
    factionId,
    includeTurns: false,
    fullDetails: true,
    limit,
  });
  return page.items;
}

export async function setFactionMember(
  db: Database,
  input: FactionMemberSetInput,
  defaultRef?: string,
): Promise<FactionMemberView> {
  const parsed = factionMemberSetInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const faction = await resolveFaction(db, campaign.id, parsed.faction);
  const character = await resolveCharacter(db, campaign.id, parsed.character);
  const row = await db.transaction(async (tx) => {
    await lockCampaign(tx, campaign.id);
    const [saved] = await tx
      .insert(factionMembers)
      .values({
        factionId: faction.id,
        characterId: character.id,
        rank: parsed.rank ?? null,
        status: parsed.status ?? "active",
        notes: parsed.notes ?? null,
      })
      .onConflictDoUpdate({
        target: [factionMembers.factionId, factionMembers.characterId],
        set: {
          ...(parsed.rank !== undefined ? { rank: parsed.rank } : {}),
          ...(parsed.status !== undefined ? { status: parsed.status } : {}),
          ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();
    if (!saved) throw badRequest("Faction membership could not be saved.");
    const now = new Date();
    await tx.update(factions).set({ updatedAt: now }).where(eq(factions.id, faction.id));
    await tx.update(characters).set({ updatedAt: now }).where(eq(characters.id, character.id));
    return saved;
  });
  return {
    characterId: character.id,
    characterName: character.name,
    rank: row.rank,
    status: row.status,
    notes: row.notes,
  };
}

export async function setFactionRelation(
  db: Database,
  input: FactionRelationSetInput,
  defaultRef?: string,
): Promise<FactionRelationView> {
  const parsed = factionRelationSetInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const from = await resolveFaction(db, campaign.id, parsed.from);
  const to = await resolveFaction(db, campaign.id, parsed.to);
  if (from.id === to.id) throw badRequest("A faction cannot have a relation with itself.");

  const row = await db.transaction(async (tx) => {
    await lockCampaign(tx, campaign.id);
    const existing = await tx
      .select()
      .from(factionRelations)
      .where(
        and(
          eq(factionRelations.campaignId, campaign.id),
          eq(factionRelations.fromFactionId, from.id),
          eq(factionRelations.toFactionId, to.id),
        ),
      )
      .orderBy(asc(factionRelations.createdAt));
    if (!parsed.kind && existing.length > 1) {
      throw badRequest("Provide kind; this faction pair has more than one relation.");
    }
    const current = parsed.kind
      ? existing.find((relation) => relation.kind === parsed.kind)
      : existing[0];
    const kind = parsed.kind ?? current?.kind ?? "neutral";
    const affinity = parsed.affinity ?? current?.affinity ?? 0;
    const [saved] = await tx
      .insert(factionRelations)
      .values({
        campaignId: campaign.id,
        fromFactionId: from.id,
        toFactionId: to.id,
        kind,
        affinity,
        notes: parsed.notes ?? null,
      })
      .onConflictDoUpdate({
        target: [
          factionRelations.campaignId,
          factionRelations.fromFactionId,
          factionRelations.toFactionId,
          factionRelations.kind,
        ],
        set: {
          ...(parsed.affinity !== undefined ? { affinity: parsed.affinity } : {}),
          ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();
    if (!saved) throw badRequest("Faction relation could not be saved.");
    await tx
      .update(factions)
      .set({ updatedAt: new Date() })
      .where(inArray(factions.id, [from.id, to.id]));
    return saved;
  });

  return {
    id: row.id,
    fromFactionId: from.id,
    fromName: from.name,
    toFactionId: to.id,
    toName: to.name,
    kind: row.kind,
    affinity: row.affinity,
    notes: row.notes,
  };
}

export async function setFactionReputation(
  db: Database,
  input: FactionReputationSetInput,
  defaultRef?: string,
): Promise<FactionReputationView> {
  const parsed = factionReputationSetInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const faction = await resolveFaction(db, campaign.id, parsed.faction);
  const character = await resolveCharacter(db, campaign.id, parsed.character);
  const row = await db.transaction(async (tx) => {
    await lockCampaign(tx, campaign.id);
    const [saved] = await tx
      .insert(factionReputation)
      .values({
        factionId: faction.id,
        characterId: character.id,
        standing: parsed.standing ?? 0,
        title: parsed.title ?? null,
        notes: parsed.notes ?? null,
      })
      .onConflictDoUpdate({
        target: [factionReputation.factionId, factionReputation.characterId],
        set: {
          ...(parsed.standing !== undefined ? { standing: parsed.standing } : {}),
          ...(parsed.title !== undefined ? { title: parsed.title } : {}),
          ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();
    if (!saved) throw badRequest("Faction reputation could not be saved.");
    const now = new Date();
    await tx.update(factions).set({ updatedAt: now }).where(eq(factions.id, faction.id));
    await tx.update(characters).set({ updatedAt: now }).where(eq(characters.id, character.id));
    return saved;
  });
  return {
    characterId: character.id,
    characterName: character.name,
    standing: row.standing,
    title: row.title,
    notes: row.notes,
  };
}
