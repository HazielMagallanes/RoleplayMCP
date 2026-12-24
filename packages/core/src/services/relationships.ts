import {
  relationshipSetInputSchema,
  type Relationship,
  type RelationshipSetInput,
} from "@roleplay/contracts";
import { alias } from "drizzle-orm/pg-core";
import { and, asc, desc, eq, inArray, lt, or } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { lockCampaign } from "../db/locks.js";
import { characters, relationships } from "../db/schema.js";
import { badRequest } from "../errors.js";
import { resolveCampaign, resolveCharacter } from "../resolvers.js";
import { decodeTimestampCursor, encodeTimestampCursor, toIso } from "../utils.js";

const fromCharacter = alias(characters, "from_character");
const toCharacter = alias(characters, "to_character");
const MAX_RELATIONSHIP_PAGE = 200;

export interface RelationshipListInput {
  campaign?: string;
  campaignId?: string;
  character?: string;
  characterId?: string;
  direction?: "from" | "to" | "both";
  limit?: number;
  cursor?: string;
}

export interface RelationshipPage {
  items: Relationship[];
  nextCursor: string | null;
}

function mapRelationship(
  row: typeof relationships.$inferSelect & {
    fromName: string;
    toName: string;
  },
): Relationship {
  return {
    id: row.id,
    fromCharacterId: row.fromCharacterId,
    fromName: row.fromName,
    toCharacterId: row.toCharacterId,
    toName: row.toName,
    kind: row.kind,
    affinity: row.affinity,
    trust: row.trust,
    notes: row.notes,
    updatedAt: toIso(row.updatedAt)!,
  };
}

export async function setRelationship(
  db: Database,
  input: RelationshipSetInput,
  defaultRef?: string,
): Promise<Relationship> {
  const parsed = relationshipSetInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const from = await resolveCharacter(db, campaign.id, parsed.from);
  const to = await resolveCharacter(db, campaign.id, parsed.to);
  if (from.id === to.id) throw badRequest("A character cannot have a relationship with itself.");

  const row = await db.transaction(async (tx) => {
    await lockCampaign(tx, campaign.id);
    const existing = await tx
      .select()
      .from(relationships)
      .where(
        and(
          eq(relationships.campaignId, campaign.id),
          eq(relationships.fromCharacterId, from.id),
          eq(relationships.toCharacterId, to.id),
        ),
      )
      .orderBy(asc(relationships.createdAt));
    if (!parsed.kind && existing.length > 1) {
      throw badRequest("Provide kind; this character pair has more than one relationship.");
    }
    const current = parsed.kind
      ? existing.find((relationship) => relationship.kind === parsed.kind)
      : existing[0];
    const kind = parsed.kind ?? current?.kind ?? "acquaintance";

    const now = new Date();
    const [created] = await tx
      .insert(relationships)
      .values({
        campaignId: campaign.id,
        fromCharacterId: from.id,
        toCharacterId: to.id,
        kind,
        affinity: parsed.affinity ?? current?.affinity ?? 0,
        trust: parsed.trust ?? current?.trust ?? 0,
        notes: parsed.notes ?? current?.notes ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          relationships.campaignId,
          relationships.fromCharacterId,
          relationships.toCharacterId,
          relationships.kind,
        ],
        set: {
          ...(parsed.affinity !== undefined ? { affinity: parsed.affinity } : {}),
          ...(parsed.trust !== undefined ? { trust: parsed.trust } : {}),
          ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
          updatedAt: now,
        },
      })
      .returning();
    await tx
      .update(characters)
      .set({ updatedAt: now })
      .where(inArray(characters.id, [from.id, to.id]));
    return created!;
  });

  return mapRelationship({ ...row, fromName: from.name, toName: to.name });
}

async function resolveRelationshipCharacter(
  db: Database,
  campaignId: string,
  input: RelationshipListInput,
): Promise<{ id: string } | null> {
  if (input.characterId) return { id: input.characterId };
  if (input.character) return resolveCharacter(db, campaignId, input.character);
  return null;
}

function characterRelationshipCondition(
  direction: RelationshipListInput["direction"],
  characterId: string,
) {
  if (direction === "from") return eq(relationships.fromCharacterId, characterId);
  if (direction === "to") return eq(relationships.toCharacterId, characterId);
  return or(
    eq(relationships.fromCharacterId, characterId),
    eq(relationships.toCharacterId, characterId),
  )!;
}

export async function listRelationships(
  db: Database,
  input: RelationshipListInput,
  defaultRef?: string,
): Promise<RelationshipPage> {
  const campaign = input.campaignId
    ? { id: input.campaignId }
    : await resolveCampaign(db, input.campaign, defaultRef);
  const conditions = [eq(relationships.campaignId, campaign.id)];
  const character = await resolveRelationshipCharacter(db, campaign.id, input);
  if (character) {
    conditions.push(characterRelationshipCondition(input.direction ?? "both", character.id));
  }
  const cursor = input.cursor ? decodeTimestampCursor(input.cursor) : null;
  if (input.cursor && !cursor) throw badRequest("Invalid cursor.");
  if (cursor) {
    conditions.push(
      or(
        lt(relationships.createdAt, cursor.createdAt),
        and(eq(relationships.createdAt, cursor.createdAt), lt(relationships.id, cursor.id)),
      )!,
    );
  }
  const limit = Math.min(Math.max(input.limit ?? 50, 1), MAX_RELATIONSHIP_PAGE);
  const rows = await db
    .select({
      relationship: relationships,
      fromName: fromCharacter.name,
      toName: toCharacter.name,
    })
    .from(relationships)
    .innerJoin(fromCharacter, eq(fromCharacter.id, relationships.fromCharacterId))
    .innerJoin(toCharacter, eq(toCharacter.id, relationships.toCharacterId))
    .where(and(...conditions))
    .orderBy(desc(relationships.createdAt), desc(relationships.id))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);
  return {
    items: pageRows.map((row) =>
      mapRelationship({ ...row.relationship, fromName: row.fromName, toName: row.toName }),
    ),
    nextCursor: hasMore && last ? encodeTimestampCursor(last.relationship) : null,
  };
}
