import {
  eventRecordInputSchema,
  eventUpdateInputSchema,
  type EventPage,
  type EventRecord,
  type EventRecordInput,
  type EventUpdateInput,
} from "@roleplay/contracts";
import { and, desc, eq, inArray, lt, lte, not, or, sql } from "drizzle-orm";
import type { Database, Transaction } from "../db/client.js";
import { characters, eventFactions, eventParticipants, events, factions } from "../db/schema.js";
import { badRequest, notFound } from "../errors.js";
import {
  resolveCampaign,
  resolveCharacter,
  resolveCharacters,
  resolveFaction,
  resolveFactions,
} from "../resolvers.js";
import {
  containsPattern,
  decodeTimestampCursor,
  encodeTimestampCursor,
  isUniqueViolation,
  previewText,
  toIso,
} from "../utils.js";

export interface EventListInput {
  campaign?: string;
  /** Internal fast paths for callers that already resolved the entities. */
  campaignId?: string;
  character?: string;
  characterId?: string;
  faction?: string;
  factionId?: string;
  kind?: "turn" | "scene" | "milestone" | "session";
  q?: string;
  includeTurns?: boolean;
  limit?: number;
  cursor?: string;
  /** Detail views opt out of the list-page text preview. */
  fullDetails?: boolean;
}

export type { EventPage };

const LIST_EVENT_TEXT_CHARS = 4_000;

interface HydrateOptions {
  maxDetailsChars?: number;
  truncated?: string[];
}

async function hydrateEvents(
  db: Database | Transaction,
  rows: (typeof events.$inferSelect)[],
  options: HydrateOptions = {},
): Promise<EventRecord[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const participantRows = await db
    .select({
      eventId: eventParticipants.eventId,
      id: characters.id,
      name: characters.name,
      role: eventParticipants.role,
    })
    .from(eventParticipants)
    .innerJoin(characters, eq(characters.id, eventParticipants.characterId))
    .where(inArray(eventParticipants.eventId, ids));
  const factionRows = await db
    .select({
      eventId: eventFactions.eventId,
      id: factions.id,
      name: factions.name,
    })
    .from(eventFactions)
    .innerJoin(factions, eq(factions.id, eventFactions.factionId))
    .where(inArray(eventFactions.eventId, ids));

  return rows.map((row) => {
    const details =
      options.maxDetailsChars === undefined
        ? row.details
        : previewText(row.details, options.maxDetailsChars);
    if (
      details !== row.details &&
      options.truncated &&
      !options.truncated.includes("eventDetails")
    ) {
      options.truncated.push("eventDetails");
    }
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      summary: row.summary,
      details,
      worldYear: row.worldYear,
      worldDateLabel: row.worldDateLabel,
      worldTimeOfDay: row.worldTimeOfDay,
      location: row.location,
      importance: row.importance,
      tags: row.tags,
      participants: participantRows
        .filter((participant) => participant.eventId === row.id)
        .map((participant) => ({
          id: participant.id,
          name: participant.name,
          role: participant.role,
        })),
      factions: factionRows
        .filter((faction) => faction.eventId === row.id)
        .map((faction) => ({ id: faction.id, name: faction.name })),
      createdAt: toIso(row.createdAt) ?? new Date(0).toISOString(),
    };
  });
}

export async function recordEvent(
  db: Database,
  input: EventRecordInput,
  defaultRef?: string,
): Promise<EventRecord> {
  const parsed = eventRecordInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const idempotencyKey = parsed.clientEventId ? `client-event:${parsed.clientEventId}` : null;

  if (idempotencyKey) {
    const [existing] = await db
      .select()
      .from(events)
      .where(and(eq(events.campaignId, campaign.id), eq(events.idempotencyKey, idempotencyKey)))
      .limit(1);
    if (existing) {
      const [hydrated] = await hydrateEvents(db, [existing]);
      if (hydrated) return hydrated;
    }
  }

  const participants = [
    ...new Map(
      (await resolveCharacters(db, campaign.id, parsed.participants)).map((participant) => [
        participant.id,
        participant,
      ]),
    ).values(),
  ];
  const eventFactionRefs = [
    ...new Map(
      (await resolveFactions(db, campaign.id, parsed.factions)).map((faction) => [
        faction.id,
        faction,
      ]),
    ).values(),
  ];

  let eventId: string;
  try {
    eventId = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(events)
        .values({
          campaignId: campaign.id,
          kind: parsed.kind,
          title: parsed.title,
          summary: parsed.summary,
          details: parsed.details ?? null,
          worldYear: parsed.worldYear ?? null,
          worldDateLabel: parsed.worldDateLabel ?? null,
          worldTimeOfDay: parsed.worldTimeOfDay ?? null,
          location: parsed.location ?? null,
          importance: parsed.importance,
          tags: parsed.tags,
          idempotencyKey,
        })
        .returning({ id: events.id });
      if (!row) throw badRequest("Event could not be recorded.");
      if (participants.length > 0) {
        await tx.insert(eventParticipants).values(
          participants.map((participant) => ({
            eventId: row.id,
            characterId: participant.id,
          })),
        );
      }
      if (eventFactionRefs.length > 0) {
        await tx.insert(eventFactions).values(
          eventFactionRefs.map((faction) => ({
            eventId: row.id,
            factionId: faction.id,
          })),
        );
      }
      return row.id;
    });
  } catch (error) {
    if (idempotencyKey && isUniqueViolation(error)) {
      const [existing] = await db
        .select()
        .from(events)
        .where(and(eq(events.campaignId, campaign.id), eq(events.idempotencyKey, idempotencyKey)))
        .limit(1);
      if (existing) {
        const [hydrated] = await hydrateEvents(db, [existing]);
        if (hydrated) return hydrated;
      }
    }
    throw error;
  }

  const [created] = await db
    .select()
    .from(events)
    .where(and(eq(events.campaignId, campaign.id), eq(events.id, eventId)))
    .limit(1);
  if (!created) throw badRequest("Event could not be read after insert.");
  const [hydrated] = await hydrateEvents(db, [created]);
  if (!hydrated) throw badRequest("Event could not be hydrated.");
  return hydrated;
}

export async function listEvents(
  db: Database,
  input: EventListInput,
  defaultRef?: string,
): Promise<EventPage> {
  const campaign = input.campaignId
    ? { id: input.campaignId }
    : await resolveCampaign(db, input.campaign, defaultRef);
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
  const conditions = [eq(events.campaignId, campaign.id)];
  if (input.kind) conditions.push(eq(events.kind, input.kind));
  else if (!input.includeTurns) conditions.push(not(eq(events.kind, "turn")));

  if (input.character || input.characterId) {
    const character = input.characterId
      ? { id: input.characterId }
      : await resolveCharacter(db, campaign.id, input.character!);
    conditions.push(
      sql`exists (select 1 from ${eventParticipants} ep where ep.event_id = ${events.id} and ep.character_id = ${character.id})`,
    );
  }
  if (input.faction || input.factionId) {
    const faction = input.factionId
      ? { id: input.factionId }
      : await resolveFaction(db, campaign.id, input.faction!);
    conditions.push(
      sql`exists (select 1 from ${eventFactions} ef where ef.event_id = ${events.id} and ef.faction_id = ${faction.id})`,
    );
  }
  if (input.q?.trim()) {
    const needle = containsPattern(input.q.trim());
    conditions.push(
      or(
        sql`${events.title} ilike ${needle}`,
        sql`${events.summary} ilike ${needle}`,
        sql`${events.details} ilike ${needle}`,
      )!,
    );
  }
  const cursor = input.cursor ? decodeTimestampCursor(input.cursor) : null;
  if (input.cursor && !cursor) throw badRequest("Invalid cursor.");
  if (cursor) {
    conditions.push(
      or(
        lt(events.createdAt, cursor.createdAt),
        and(eq(events.createdAt, cursor.createdAt), lt(events.id, cursor.id)),
      )!,
    );
  }

  const rows = await db
    .select()
    .from(events)
    .where(and(...conditions))
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const truncated: string[] = [];
  const items = await hydrateEvents(db, pageRows, {
    ...(input.fullDetails ? {} : { maxDetailsChars: LIST_EVENT_TEXT_CHARS }),
    truncated,
  });
  const last = pageRows.at(-1);
  return {
    items,
    nextCursor: hasMore && last ? encodeTimestampCursor(last) : null,
    ...(truncated.length > 0 ? { truncated } : {}),
  };
}

export async function updateEvent(
  db: Database,
  input: EventUpdateInput,
  defaultRef?: string,
): Promise<EventRecord> {
  const parsed = eventUpdateInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const [existing] = await db
    .select()
    .from(events)
    .where(and(eq(events.campaignId, campaign.id), eq(events.id, parsed.event)))
    .limit(1);
  if (!existing) throw notFound("Event", parsed.event);

  const update: Partial<typeof events.$inferInsert> = { updatedAt: new Date() };
  if (parsed.title !== undefined) update.title = parsed.title;
  if (parsed.summary !== undefined) update.summary = parsed.summary;
  if (parsed.details !== undefined) update.details = parsed.details;
  if (parsed.worldYear !== undefined) update.worldYear = parsed.worldYear;
  if (parsed.worldDateLabel !== undefined) update.worldDateLabel = parsed.worldDateLabel;
  if (parsed.worldTimeOfDay !== undefined) update.worldTimeOfDay = parsed.worldTimeOfDay;
  if (parsed.location !== undefined) update.location = parsed.location;
  if (parsed.importance !== undefined) update.importance = parsed.importance;
  if (parsed.tags !== undefined) update.tags = parsed.tags;

  const [row] = await db.update(events).set(update).where(eq(events.id, existing.id)).returning();
  if (!row) throw notFound("Event", parsed.event);
  const [hydrated] = await hydrateEvents(db, [row]);
  if (!hydrated) throw badRequest("Event could not be hydrated.");
  return hydrated;
}

export async function getRecentEvents(
  db: Database,
  campaignId: string,
  limit = 10,
  includeTurns = false,
): Promise<EventRecord[]> {
  const conditions = [eq(events.campaignId, campaignId)];
  if (!includeTurns) conditions.push(not(eq(events.kind, "turn")));
  const rows = await db
    .select()
    .from(events)
    .where(and(...conditions))
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(limit);
  return hydrateEvents(db, rows);
}

export async function getLatestTurn(db: Database, campaignId: string): Promise<EventRecord | null> {
  const [row] = await db
    .select()
    .from(events)
    .where(and(eq(events.campaignId, campaignId), eq(events.kind, "turn")))
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(1);
  if (!row) return null;
  const [hydrated] = await hydrateEvents(db, [row]);
  return hydrated ?? null;
}

/**
 * Per-character recent history in one query. The window function keeps each
 * character's latest N events instead of issuing one query per character.
 */
export async function getEventsForCharacters(
  db: Database,
  campaignId: string,
  characterIds: string[],
  limit = 10,
  includeTurns = false,
): Promise<Map<string, EventRecord[]>> {
  const result = new Map<string, EventRecord[]>();
  if (characterIds.length === 0) return result;

  const conditions = [
    eq(events.campaignId, campaignId),
    inArray(eventParticipants.characterId, characterIds),
  ];
  if (!includeTurns) conditions.push(not(eq(events.kind, "turn")));

  const ranked = db
    .select({
      eventId: events.id,
      characterId: eventParticipants.characterId,
      rank: sql<number>`(row_number() over (partition by ${eventParticipants.characterId} order by ${events.createdAt} desc, ${events.id} desc))::int`.as(
        "rank",
      ),
    })
    .from(eventParticipants)
    .innerJoin(events, eq(events.id, eventParticipants.eventId))
    .where(and(...conditions))
    .as("ranked_events");

  const rows = await db
    .select({ event: events, characterId: ranked.characterId })
    .from(ranked)
    .innerJoin(events, eq(events.id, ranked.eventId))
    .where(lte(ranked.rank, limit))
    .orderBy(desc(events.createdAt), desc(events.id));

  const uniqueEvents = [...new Map(rows.map((row) => [row.event.id, row.event])).values()];
  const hydrated = await hydrateEvents(db, uniqueEvents);
  const eventById = new Map(hydrated.map((event) => [event.id, event]));
  for (const row of rows) {
    const event = eventById.get(row.event.id);
    if (!event) continue;
    const list = result.get(row.characterId) ?? [];
    list.push(event);
    result.set(row.characterId, list);
  }
  return result;
}

export async function getEventsForCharacter(
  db: Database,
  campaignId: string,
  characterId: string,
  limit = 10,
  includeTurns = false,
): Promise<EventRecord[]> {
  const result = await getEventsForCharacters(db, campaignId, [characterId], limit, includeTurns);
  return result.get(characterId) ?? [];
}
