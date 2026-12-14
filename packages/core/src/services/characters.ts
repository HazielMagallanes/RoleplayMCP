import {
  characterCreateInputSchema,
  characterUpdateInputSchema,
  type CharacterCreateInput,
  type CharacterDetail,
  type CharacterPage,
  type CharacterSummary,
  type CharacterUpdateInput,
  type Relationship,
} from "@roleplay/contracts";
import { and, asc, desc, eq, gt, ilike, inArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Database } from "../db/client.js";
import { lockCampaign } from "../db/locks.js";
import {
  characterSkills,
  characterStats,
  characters,
  factionMembers,
  factions,
  inventory,
  items,
  media,
  relationships,
  skills,
  statDefinitions,
} from "../db/schema.js";
import { badRequest, notFound } from "../errors.js";
import { mediaUrl } from "../media/urls.js";
import { resolveCampaign, resolveCharacter, resolveCharacterRecord } from "../resolvers.js";
import { toImageAttribution } from "./media.js";
import {
  capRows,
  containsPattern,
  decodeKeysetCursor,
  encodeKeysetCursor,
  previewText,
  toIso,
} from "../utils.js";
import { getEventsForCharacter, getEventsForCharacters } from "./events.js";
import { getCharacterInventory } from "./items.js";
import { listRelationships } from "./relationships.js";
import { getCharacterSkills } from "./skills.js";
import { getCharacterStats } from "./stats.js";

export type CharacterDetailView = CharacterDetail;

export interface CharacterListInput {
  campaign?: string;
  /** Internal fast path for callers that already resolved the campaign. */
  campaignId?: string;
  role?: "pc" | "npc";
  status?: string;
  q?: string;
  limit?: number;
  cursor?: string;
}

export type { CharacterPage };

type CharacterSummaryRow = Pick<
  typeof characters.$inferSelect,
  | "id"
  | "campaignId"
  | "name"
  | "role"
  | "status"
  | "summary"
  | "aliases"
  | "tags"
  | "importance"
  | "imageId"
  | "updatedAt"
>;

function placeholderFor(
  role: "pc" | "npc",
  hasImage: boolean,
): "pc_question" | "npc_mystery" | "none" {
  if (hasImage) return "none";
  return role === "pc" ? "pc_question" : "npc_mystery";
}

function mapSummary(row: CharacterSummaryRow, relationship: Relationship | null): CharacterSummary {
  return {
    id: row.id,
    campaignId: row.campaignId,
    name: row.name,
    role: row.role,
    status: row.status,
    summary: row.summary,
    aliases: row.aliases,
    tags: row.tags,
    importance: row.importance,
    imageUrl: mediaUrl(row.imageId, "card"),
    placeholder: placeholderFor(row.role, Boolean(row.imageId)),
    relationship: relationship
      ? {
          kind: relationship.kind,
          affinity: relationship.affinity,
          trust: relationship.trust,
          notes: relationship.notes,
        }
      : null,
    updatedAt: toIso(row.updatedAt) ?? new Date(0).toISOString(),
  };
}

async function pcRelationships(
  db: Database,
  campaignId: string,
  targetIds: string[],
): Promise<Map<string, Relationship>> {
  const result = new Map<string, Relationship>();
  if (targetIds.length === 0) return result;
  const [pc] = await db
    .select({ id: characters.id, name: characters.name })
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), eq(characters.role, "pc")))
    .orderBy(asc(characters.createdAt))
    .limit(1);
  if (!pc) return result;

  const fromCharacter = alias(characters, "pc_relationship_from");
  const toCharacter = alias(characters, "pc_relationship_to");
  const rows = await db
    .select({
      relationship: relationships,
      fromName: fromCharacter.name,
      toName: toCharacter.name,
    })
    .from(relationships)
    .innerJoin(fromCharacter, eq(fromCharacter.id, relationships.fromCharacterId))
    .innerJoin(toCharacter, eq(toCharacter.id, relationships.toCharacterId))
    .where(
      and(
        eq(relationships.campaignId, campaignId),
        eq(relationships.fromCharacterId, pc.id),
        inArray(relationships.toCharacterId, targetIds),
      ),
    )
    .orderBy(asc(relationships.createdAt));

  for (const row of rows) {
    if (result.has(row.relationship.toCharacterId)) continue;
    result.set(row.relationship.toCharacterId, {
      id: row.relationship.id,
      fromCharacterId: row.relationship.fromCharacterId,
      fromName: row.fromName,
      toCharacterId: row.relationship.toCharacterId,
      toName: row.toName,
      kind: row.relationship.kind,
      affinity: row.relationship.affinity,
      trust: row.relationship.trust,
      notes: row.relationship.notes,
      updatedAt: toIso(row.relationship.updatedAt) ?? new Date(0).toISOString(),
    });
  }
  return result;
}

export async function listCharacters(
  db: Database,
  input: CharacterListInput,
  defaultRef?: string,
): Promise<CharacterPage> {
  const campaign = input.campaignId
    ? { id: input.campaignId }
    : await resolveCampaign(db, input.campaign, defaultRef);
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const conditions = [eq(characters.campaignId, campaign.id)];
  if (input.role) conditions.push(eq(characters.role, input.role));
  if (input.status) {
    conditions.push(sql`lower(${characters.status}) = ${input.status.trim().toLowerCase()}`);
  }
  if (input.q?.trim()) {
    const needle = containsPattern(input.q.trim());
    conditions.push(or(ilike(characters.name, needle), ilike(characters.summary, needle))!);
  }
  const cursor = input.cursor ? decodeKeysetCursor(input.cursor) : null;
  if (input.cursor && !cursor) throw badRequest("Invalid cursor.");
  if (cursor) {
    conditions.push(
      or(
        gt(characters.name, cursor.name),
        and(eq(characters.name, cursor.name), gt(characters.id, cursor.id)),
      )!,
    );
  }
  const rows = await db
    .select({
      id: characters.id,
      campaignId: characters.campaignId,
      name: characters.name,
      role: characters.role,
      status: characters.status,
      summary: characters.summary,
      aliases: characters.aliases,
      tags: characters.tags,
      importance: characters.importance,
      imageId: characters.imageId,
      updatedAt: characters.updatedAt,
    })
    .from(characters)
    .where(and(...conditions))
    .orderBy(asc(characters.name), asc(characters.id))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const relations = await pcRelationships(
    db,
    campaign.id,
    pageRows.filter((row) => row.role === "npc").map((row) => row.id),
  );
  const last = pageRows.at(-1);
  return {
    items: pageRows.map((row) =>
      mapSummary(row, row.role === "npc" ? (relations.get(row.id) ?? null) : null),
    ),
    nextCursor: hasMore && last ? encodeKeysetCursor(last) : null,
  };
}

/**
 * Top NPCs for the session context. Rank by importance first, then by the
 * default PC's relationship strength, instead of taking an alphabetical slice
 * of the first 100 characters.
 */
export async function listKeyNpcs(
  db: Database,
  campaignId: string,
  limit = 10,
): Promise<CharacterSummary[]> {
  const bounded = Math.min(Math.max(limit, 1), 50);
  const [pc] = await db
    .select({ id: characters.id, name: characters.name })
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), eq(characters.role, "pc")))
    .orderBy(asc(characters.createdAt))
    .limit(1);
  const defaultRelationship = db
    .selectDistinctOn([relationships.toCharacterId], {
      id: relationships.id,
      campaignId: relationships.campaignId,
      fromCharacterId: relationships.fromCharacterId,
      toCharacterId: relationships.toCharacterId,
      kind: relationships.kind,
      affinity: relationships.affinity,
      trust: relationships.trust,
      notes: relationships.notes,
      createdAt: relationships.createdAt,
      updatedAt: relationships.updatedAt,
    })
    .from(relationships)
    .where(
      pc?.id
        ? and(eq(relationships.campaignId, campaignId), eq(relationships.fromCharacterId, pc.id))
        : sql`false`,
    )
    .orderBy(
      asc(relationships.toCharacterId),
      desc(sql`abs(${relationships.affinity})`),
      asc(relationships.createdAt),
      asc(relationships.id),
    )
    .as("default_pc_relationship");

  const rows = await db
    .select({
      id: characters.id,
      campaignId: characters.campaignId,
      name: characters.name,
      role: characters.role,
      status: characters.status,
      summary: characters.summary,
      aliases: characters.aliases,
      tags: characters.tags,
      importance: characters.importance,
      imageId: characters.imageId,
      updatedAt: characters.updatedAt,
      relationshipId: defaultRelationship.id,
      relationshipKind: defaultRelationship.kind,
      relationshipAffinity: defaultRelationship.affinity,
      relationshipTrust: defaultRelationship.trust,
      relationshipNotes: defaultRelationship.notes,
      relationshipUpdatedAt: defaultRelationship.updatedAt,
    })
    .from(characters)
    .leftJoin(defaultRelationship, eq(defaultRelationship.toCharacterId, characters.id))
    .where(and(eq(characters.campaignId, campaignId), eq(characters.role, "npc")))
    .orderBy(
      desc(characters.importance),
      desc(sql`abs(coalesce(${defaultRelationship.affinity}, 0))`),
      asc(characters.name),
      asc(characters.id),
    )
    .limit(bounded);
  return rows.map((row) => {
    const relationship =
      row.relationshipId && row.relationshipKind
        ? {
            id: row.relationshipId,
            fromCharacterId: pc?.id ?? "",
            fromName: pc?.name ?? "",
            toCharacterId: row.id,
            toName: row.name,
            kind: row.relationshipKind,
            affinity: row.relationshipAffinity ?? 0,
            trust: row.relationshipTrust ?? 0,
            notes: row.relationshipNotes,
            updatedAt: toIso(row.relationshipUpdatedAt) ?? new Date(0).toISOString(),
          }
        : null;
    return mapSummary(row, relationship);
  });
}

export async function createCharacter(
  db: Database,
  input: CharacterCreateInput,
  defaultRef?: string,
): Promise<CharacterDetailView> {
  const parsed = characterCreateInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const [row] = await db
    .insert(characters)
    .values({
      campaignId: campaign.id,
      name: parsed.name,
      role: parsed.role,
      status: parsed.status,
      summary: parsed.summary ?? null,
      description: parsed.description ?? null,
      personality: parsed.personality ?? null,
      backstory: parsed.backstory ?? null,
      appearance: parsed.appearance ?? null,
      aliases: parsed.aliases,
      tags: parsed.tags,
      importance: parsed.importance,
      agentImagesBlocked: parsed.role === "pc",
    })
    .returning();
  if (!row) throw badRequest("Character could not be created.");
  return getCharacterById(db, campaign.id, row.id);
}

export async function updateCharacter(
  db: Database,
  input: CharacterUpdateInput,
  defaultRef?: string,
): Promise<CharacterDetailView> {
  const parsed = characterUpdateInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const character = await resolveCharacter(db, campaign.id, parsed.character);
  const row = await db.transaction(async (tx) => {
    await lockCampaign(tx, campaign.id);
    const [updated] = await tx
      .update(characters)
      .set({
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.role !== undefined ? { role: parsed.role } : {}),
        // Sticky PC image guard: becoming a PC blocks agent art forever, and
        // dropping the role does not re-open the gate. The user's web upload
        // path is separate and remains available.
        ...(parsed.role === "pc" ? { agentImagesBlocked: true } : {}),
        ...(parsed.status !== undefined ? { status: parsed.status } : {}),
        ...(parsed.summary !== undefined ? { summary: parsed.summary } : {}),
        ...(parsed.description !== undefined ? { description: parsed.description } : {}),
        ...(parsed.personality !== undefined ? { personality: parsed.personality } : {}),
        ...(parsed.backstory !== undefined ? { backstory: parsed.backstory } : {}),
        ...(parsed.appearance !== undefined ? { appearance: parsed.appearance } : {}),
        ...(parsed.aliases !== undefined ? { aliases: parsed.aliases } : {}),
        ...(parsed.tags !== undefined ? { tags: parsed.tags } : {}),
        ...(parsed.importance !== undefined ? { importance: parsed.importance } : {}),
        updatedAt: new Date(),
      })
      .where(eq(characters.id, character.id))
      .returning();
    if (!updated) throw notFound("Character", parsed.character);
    return updated;
  });
  return getCharacterById(db, campaign.id, row.id);
}

export async function getCharacterById(
  db: Database,
  campaignId: string,
  ref: string,
): Promise<CharacterDetailView> {
  const row = await resolveCharacterRecord(db, campaignId, ref);
  const truncated: string[] = [];

  const [stats, skills, inventory, relationRows, eventRows, factionRows, imageRow] =
    await Promise.all([
      getCharacterStats(db, campaignId, row.id, truncated),
      getCharacterSkills(db, row.id, truncated),
      getCharacterInventory(db, row.id, truncated),
      listRelationships(
        db,
        { campaignId, characterId: row.id, direction: "both", limit: 200 },
        campaignId,
      ).then((page) => {
        if (page.nextCursor) truncated.push("relationships");
        return page.items;
      }),
      getEventsForCharacter(db, campaignId, row.id, 10),
      db
        .select({
          factionId: factions.id,
          name: factions.name,
          rank: factionMembers.rank,
          status: factionMembers.status,
        })
        .from(factionMembers)
        .innerJoin(factions, eq(factions.id, factionMembers.factionId))
        .where(eq(factionMembers.characterId, row.id))
        .orderBy(asc(factions.name))
        .limit(501),
      row.imageId
        ? db.select().from(media).where(eq(media.id, row.imageId)).limit(1)
        : Promise.resolve([]),
    ]);
  const visibleFactions = capRows(factionRows, 500, "factions", truncated);

  const summary = mapSummary(
    row,
    row.role === "npc"
      ? ((await pcRelationships(db, campaignId, [row.id])).get(row.id) ?? null)
      : null,
  );

  return {
    ...summary,
    description: row.description,
    personality: row.personality,
    backstory: row.backstory,
    appearance: row.appearance,
    imageAttribution: toImageAttribution(imageRow[0]),
    stats,
    skills,
    inventory,
    relationships: relationRows,
    factions: visibleFactions.map((faction) => ({
      factionId: faction.factionId,
      name: faction.name,
      rank: faction.rank,
      status: faction.status,
    })),
    events: eventRows,
    createdAt: toIso(row.createdAt) ?? new Date(0).toISOString(),
    ...(truncated.length > 0 ? { truncated } : {}),
  };
}

/**
 * Load complete sheets for several characters without the per-character
 * round-trips of getCharacterById. Used by campaign_context, which runs on
 * every session start.
 */
export interface CharacterBulkOptions {
  /** Truncate long text fields and mark `characterText` in `truncated`. */
  maxTextChars?: number;
  maxRelationshipRows?: number;
  maxChildRows?: number;
}

export async function getCharacterDetailsByIds(
  db: Database,
  campaignId: string,
  ids: string[],
  truncated: string[] = [],
  options: CharacterBulkOptions = {},
): Promise<CharacterDetailView[]> {
  if (ids.length === 0) return [];
  const childCap = Math.min(Math.max(options.maxChildRows ?? 5000, 1), 5000);
  const relationshipCap = Math.min(Math.max(options.maxRelationshipRows ?? 5000, 1), 5000);
  const preview = (value: string | null): string | null => {
    if (options.maxTextChars === undefined) return value;
    const shortened = previewText(value, options.maxTextChars);
    if (shortened !== value && !truncated.includes("characterText")) {
      truncated.push("characterText");
    }
    return shortened;
  };

  const rows = await db
    .select()
    .from(characters)
    .where(and(eq(characters.campaignId, campaignId), inArray(characters.id, ids)))
    .orderBy(asc(characters.name));
  if (rows.length === 0) return [];

  const fromCharacter = alias(characters, "bulk_relationship_from");
  const toCharacter = alias(characters, "bulk_relationship_to");
  const [
    definitionRows,
    statRowsRaw,
    skillRowsRaw,
    inventoryRowsRaw,
    relationshipRowsRaw,
    factionRowsRaw,
    mediaRows,
  ] = await Promise.all([
    db
      .select()
      .from(statDefinitions)
      .where(eq(statDefinitions.campaignId, campaignId))
      .orderBy(asc(statDefinitions.sortOrder), asc(statDefinitions.name))
      .limit(501),
    db.select().from(characterStats).where(inArray(characterStats.characterId, ids)).limit(5001),
    db
      .select({
        characterId: characterSkills.characterId,
        skillId: skills.id,
        name: skills.name,
        icon: skills.icon,
        category: skills.category,
        description: skills.description,
        imageId: skills.imageId,
        mastery: characterSkills.mastery,
        rank: characterSkills.rank,
        notes: characterSkills.notes,
      })
      .from(characterSkills)
      .innerJoin(skills, eq(skills.id, characterSkills.skillId))
      .where(inArray(characterSkills.characterId, ids))
      .orderBy(asc(skills.name))
      .limit(childCap + 1),
    db
      .select({
        characterId: inventory.characterId,
        itemId: items.id,
        name: items.name,
        icon: items.icon,
        type: items.type,
        rarity: items.rarity,
        imageId: items.imageId,
        quantity: inventory.quantity,
        equipped: inventory.equipped,
        notes: inventory.notes,
      })
      .from(inventory)
      .innerJoin(items, eq(items.id, inventory.itemId))
      .where(inArray(inventory.characterId, ids))
      .orderBy(asc(items.name))
      .limit(childCap + 1),
    db
      .select({
        relationship: relationships,
        fromName: fromCharacter.name,
        toName: toCharacter.name,
      })
      .from(relationships)
      .innerJoin(fromCharacter, eq(fromCharacter.id, relationships.fromCharacterId))
      .innerJoin(toCharacter, eq(toCharacter.id, relationships.toCharacterId))
      .where(
        and(
          eq(relationships.campaignId, campaignId),
          or(
            inArray(relationships.fromCharacterId, ids),
            inArray(relationships.toCharacterId, ids),
          ),
        ),
      )
      .orderBy(asc(fromCharacter.name), asc(toCharacter.name), asc(relationships.kind))
      .limit(relationshipCap + 1),
    db
      .select({
        characterId: factionMembers.characterId,
        factionId: factions.id,
        name: factions.name,
        rank: factionMembers.rank,
        status: factionMembers.status,
      })
      .from(factionMembers)
      .innerJoin(factions, eq(factions.id, factionMembers.factionId))
      .where(inArray(factionMembers.characterId, ids))
      .orderBy(asc(factions.name))
      .limit(5001),
    rows.some((row) => row.imageId)
      ? db
          .select()
          .from(media)
          .where(
            inArray(
              media.id,
              rows.map((row) => row.imageId).filter((id): id is string => Boolean(id)),
            ),
          )
      : Promise.resolve([]),
  ]);

  const markTruncated = (name: string): void => {
    if (!truncated.includes(name)) truncated.push(name);
  };
  const bound = <T>(rows: T[], cap: number, name: string): T[] => {
    if (rows.length <= cap) return rows;
    markTruncated(name);
    return rows.slice(0, cap);
  };
  const definitions = bound(definitionRows, 500, "stats");
  const statRows = bound(statRowsRaw, 5000, "stats");
  const skillRows = bound(skillRowsRaw, childCap, "skills");
  const inventoryRows = bound(inventoryRowsRaw, childCap, "inventory");
  const relationshipRows = bound(relationshipRowsRaw, relationshipCap, "relationships");
  const factionRows = bound(factionRowsRaw, 5000, "factions");

  const statByCharacter = new Map<string, Map<string, typeof characterStats.$inferSelect>>();
  for (const stat of statRows) {
    const map =
      statByCharacter.get(stat.characterId) ??
      new Map<string, typeof characterStats.$inferSelect>();
    map.set(stat.statId, stat);
    statByCharacter.set(stat.characterId, map);
  }
  const skillsByCharacter = new Map<string, CharacterDetailView["skills"]>();
  for (const skill of skillRows) {
    const list = skillsByCharacter.get(skill.characterId) ?? [];
    list.push({
      skillId: skill.skillId,
      name: skill.name,
      icon: skill.icon,
      category: skill.category,
      description: preview(skill.description),
      mastery: skill.mastery,
      rank: skill.rank,
      notes: skill.notes,
      imageUrl: mediaUrl(skill.imageId, "card"),
    });
    skillsByCharacter.set(skill.characterId, list);
  }
  const inventoryByCharacter = new Map<string, CharacterDetailView["inventory"]>();
  for (const entry of inventoryRows) {
    const list = inventoryByCharacter.get(entry.characterId) ?? [];
    list.push({
      itemId: entry.itemId,
      name: entry.name,
      icon: entry.icon,
      type: entry.type,
      rarity: entry.rarity,
      quantity: entry.quantity,
      equipped: entry.equipped,
      notes: preview(entry.notes),
      imageUrl: mediaUrl(entry.imageId, "card"),
    });
    inventoryByCharacter.set(entry.characterId, list);
  }
  const relationshipsByCharacter = new Map<string, CharacterDetailView["relationships"]>();
  for (const row of relationshipRows) {
    const relationship = {
      id: row.relationship.id,
      fromCharacterId: row.relationship.fromCharacterId,
      fromName: row.fromName,
      toCharacterId: row.relationship.toCharacterId,
      toName: row.toName,
      kind: row.relationship.kind,
      affinity: row.relationship.affinity,
      trust: row.relationship.trust,
      notes: preview(row.relationship.notes),
      updatedAt: toIso(row.relationship.updatedAt) ?? new Date(0).toISOString(),
    };
    for (const characterId of [row.relationship.fromCharacterId, row.relationship.toCharacterId]) {
      if (!ids.includes(characterId)) continue;
      const list = relationshipsByCharacter.get(characterId) ?? [];
      list.push(relationship);
      relationshipsByCharacter.set(characterId, list);
    }
  }
  const factionsByCharacter = new Map<string, CharacterDetailView["factions"]>();
  for (const faction of factionRows) {
    const list = factionsByCharacter.get(faction.characterId) ?? [];
    list.push({
      factionId: faction.factionId,
      name: faction.name,
      rank: faction.rank,
      status: faction.status,
    });
    factionsByCharacter.set(faction.characterId, list);
  }
  const mediaById = new Map(mediaRows.map((row) => [row.id, row]));
  const npcIds = rows.filter((row) => row.role === "npc").map((row) => row.id);
  const npcRelationships = await pcRelationships(db, campaignId, npcIds);
  const eventsByCharacter = await getEventsForCharacters(
    db,
    campaignId,
    rows.map((row) => row.id),
    10,
  );
  for (const events of eventsByCharacter.values()) {
    for (const event of events) {
      event.details = preview(event.details);
    }
  }

  return rows.map((row) => {
    const stats = (definitions ?? []).map((definition) => {
      const value = statByCharacter.get(row.id)?.get(definition.id);
      const storedMax = value?.maxValue;
      return {
        key: definition.key,
        name: definition.name,
        value: value?.value ?? definition.defaultValue,
        maxValue: storedMax == null ? null : Math.min(storedMax, definition.maxValue),
        minValue: definition.minValue,
        category: definition.category,
        description: preview(definition.description),
        sortOrder: definition.sortOrder,
      };
    });
    const image = row.imageId ? mediaById.get(row.imageId) : undefined;
    const summary = mapSummary(
      row,
      row.role === "npc" ? (npcRelationships.get(row.id) ?? null) : null,
    );
    return {
      ...summary,
      description: preview(row.description),
      personality: preview(row.personality),
      backstory: preview(row.backstory),
      appearance: preview(row.appearance),
      imageAttribution: toImageAttribution(image),
      stats,
      skills: skillsByCharacter.get(row.id) ?? [],
      inventory: inventoryByCharacter.get(row.id) ?? [],
      relationships: relationshipsByCharacter.get(row.id) ?? [],
      factions: factionsByCharacter.get(row.id) ?? [],
      events: eventsByCharacter.get(row.id) ?? [],
      createdAt: toIso(row.createdAt) ?? new Date(0).toISOString(),
    };
  });
}
