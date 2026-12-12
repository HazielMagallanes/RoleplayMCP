import {
  MAX_INVENTORY_QUANTITY,
  turnCommitInputSchema,
  type TurnChange,
  type TurnCommitInput,
  type TurnCommitResult,
} from "@roleplay/contracts";
import { and, asc, eq, inArray, max } from "drizzle-orm";
import { createHash } from "node:crypto";
import type { Database, Transaction } from "../db/client.js";
import { lockCampaign } from "../db/locks.js";
import {
  campaigns,
  characterSkills,
  characterStats,
  characters,
  eventFactions,
  eventParticipants,
  events,
  factionReputation,
  factions,
  inventory,
  relationships,
  statDefinitions,
  worldSections,
} from "../db/schema.js";
import { badRequest } from "../errors.js";
import {
  resolveCampaign,
  resolveCharacter,
  resolveCharacters,
  resolveFaction,
  resolveFactions,
  resolveItem,
  resolveSkill,
  type ResolvedEntity,
} from "../resolvers.js";
import {
  assertNever,
  clamp,
  deriveTitleFromSummary,
  isUniqueViolation,
  masteryRank,
  normalizeKey,
} from "../utils.js";

export interface TurnCommitOptions {
  sessionRef?: string;
}

interface TurnMutationState {
  characters: Map<string, ResolvedEntity>;
  factions: Map<string, ResolvedEntity>;
  items: Map<string, ResolvedEntity>;
  skills: Map<string, ResolvedEntity>;
  touchedCharacters: Set<string>;
  touchedFactions: Set<string>;
}

function createTurnState(): TurnMutationState {
  return {
    characters: new Map(),
    factions: new Map(),
    items: new Map(),
    skills: new Map(),
    touchedCharacters: new Set(),
    touchedFactions: new Set(),
  };
}

function cacheKey(ref: string): string {
  return ref.trim().toLowerCase();
}

async function cachedCharacter(
  tx: Transaction,
  campaignId: string,
  ref: string,
  cache: Map<string, ResolvedEntity>,
): Promise<ResolvedEntity> {
  const key = cacheKey(ref);
  const existing = cache.get(key);
  if (existing) return existing;
  const resolved = await resolveCharacter(tx, campaignId, ref);
  cache.set(key, resolved);
  cache.set(resolved.id, resolved);
  return resolved;
}

async function cachedFaction(
  tx: Transaction,
  campaignId: string,
  ref: string,
  cache: Map<string, ResolvedEntity>,
): Promise<ResolvedEntity> {
  const key = cacheKey(ref);
  const existing = cache.get(key);
  if (existing) return existing;
  const resolved = await resolveFaction(tx, campaignId, ref);
  cache.set(key, resolved);
  cache.set(resolved.id, resolved);
  return resolved;
}

async function cachedItem(
  tx: Transaction,
  campaignId: string,
  ref: string,
  cache: Map<string, ResolvedEntity>,
): Promise<ResolvedEntity> {
  const key = cacheKey(ref);
  const existing = cache.get(key);
  if (existing) return existing;
  const resolved = await resolveItem(tx, campaignId, ref);
  cache.set(key, resolved);
  cache.set(resolved.id, resolved);
  return resolved;
}

async function cachedSkill(
  tx: Transaction,
  campaignId: string,
  ref: string,
  cache: Map<string, ResolvedEntity>,
): Promise<ResolvedEntity> {
  const key = cacheKey(ref);
  const existing = cache.get(key);
  if (existing) return existing;
  const resolved = await resolveSkill(tx, campaignId, ref);
  cache.set(key, resolved);
  cache.set(resolved.id, resolved);
  return resolved;
}

async function flushTouchedEntities(tx: Transaction, state: TurnMutationState): Promise<void> {
  const now = new Date();
  if (state.touchedCharacters.size > 0) {
    await tx
      .update(characters)
      .set({ updatedAt: now })
      .where(inArray(characters.id, [...state.touchedCharacters]));
  }
  if (state.touchedFactions.size > 0) {
    await tx
      .update(factions)
      .set({ updatedAt: now })
      .where(inArray(factions.id, [...state.touchedFactions]));
  }
}

async function applyChange(
  tx: Transaction,
  campaignId: string,
  change: TurnChange,
  state: TurnMutationState,
): Promise<void> {
  const now = new Date();
  switch (change.op) {
    case "stat": {
      const character = await cachedCharacter(tx, campaignId, change.character, state.characters);
      const [definition] = await tx
        .select()
        .from(statDefinitions)
        .where(and(eq(statDefinitions.campaignId, campaignId), eq(statDefinitions.key, change.key)))
        .limit(1);
      if (!definition) throw badRequest(`Stat definition "${change.key}" was not found.`);
      const [current] = await tx
        .select()
        .from(characterStats)
        .where(
          and(
            eq(characterStats.characterId, character.id),
            eq(characterStats.statId, definition.id),
          ),
        )
        .limit(1);
      const base = current?.value ?? definition.defaultValue;
      if (
        change.maxValue !== undefined &&
        change.maxValue !== null &&
        (change.maxValue < definition.minValue || change.maxValue > definition.maxValue)
      ) {
        throw badRequest(
          `Stat "${change.key}" maxValue must be within ${definition.minValue}..${definition.maxValue}.`,
        );
      }
      const effectiveMax =
        change.maxValue !== undefined
          ? (change.maxValue ?? definition.maxValue)
          : (current?.maxValue ?? definition.maxValue);
      const requested = change.value ?? base + (change.delta ?? 0);
      if (
        change.maxValue !== undefined &&
        change.maxValue !== null &&
        change.maxValue < requested
      ) {
        throw badRequest(`Stat "${change.key}" maxValue cannot be below its value.`);
      }
      const next = clamp(
        requested,
        definition.minValue,
        Math.min(definition.maxValue, effectiveMax),
      );
      if (next < definition.minValue || next > definition.maxValue) {
        throw badRequest(
          `Stat "${change.key}" value ${next} is outside ${definition.minValue}..${definition.maxValue}.`,
        );
      }
      const storedMax =
        change.maxValue !== undefined
          ? change.maxValue
          : current?.maxValue !== undefined && current.maxValue !== null
            ? Math.min(definition.maxValue, Math.max(definition.minValue, current.maxValue, next))
            : null;
      await tx
        .insert(characterStats)
        .values({
          characterId: character.id,
          statId: definition.id,
          value: next,
          maxValue: storedMax,
          notes: change.notes ?? current?.notes ?? null,
        })
        .onConflictDoUpdate({
          target: [characterStats.characterId, characterStats.statId],
          set: {
            value: next,
            ...(change.maxValue !== undefined || storedMax !== (current?.maxValue ?? null)
              ? { maxValue: storedMax }
              : {}),
            ...(change.notes !== undefined ? { notes: change.notes } : {}),
            updatedAt: now,
          },
        });
      state.touchedCharacters.add(character.id);
      return;
    }
    case "inventory": {
      const character = await cachedCharacter(tx, campaignId, change.character, state.characters);
      const item = await cachedItem(tx, campaignId, change.item, state.items);
      const [current] = await tx
        .select()
        .from(inventory)
        .where(and(eq(inventory.characterId, character.id), eq(inventory.itemId, item.id)))
        .limit(1);
      const nextQuantity =
        change.quantity ?? (current?.quantity ?? 0) + (change.quantityDelta ?? 0);
      if (nextQuantity <= 0) {
        if (current) await tx.delete(inventory).where(eq(inventory.id, current.id));
        state.touchedCharacters.add(character.id);
        return;
      }
      if (nextQuantity > MAX_INVENTORY_QUANTITY) {
        throw badRequest(`Inventory quantity cannot exceed ${MAX_INVENTORY_QUANTITY}.`);
      }
      if (current) {
        await tx
          .update(inventory)
          .set({
            quantity: nextQuantity,
            ...(change.equipped !== undefined ? { equipped: change.equipped } : {}),
            ...(change.notes !== undefined ? { notes: change.notes } : {}),
            updatedAt: now,
          })
          .where(eq(inventory.id, current.id));
      } else {
        await tx.insert(inventory).values({
          characterId: character.id,
          itemId: item.id,
          quantity: nextQuantity,
          equipped: change.equipped ?? false,
          notes: change.notes ?? null,
        });
      }
      state.touchedCharacters.add(character.id);
      return;
    }
    case "skill": {
      const character = await cachedCharacter(tx, campaignId, change.character, state.characters);
      const skill = await cachedSkill(tx, campaignId, change.skill, state.skills);
      const [current] = await tx
        .select()
        .from(characterSkills)
        .where(
          and(eq(characterSkills.characterId, character.id), eq(characterSkills.skillId, skill.id)),
        )
        .limit(1);
      const base = current?.mastery ?? 0;
      const next = clamp(change.mastery ?? base + (change.delta ?? 0), 0, 100);
      await tx
        .insert(characterSkills)
        .values({
          characterId: character.id,
          skillId: skill.id,
          mastery: next,
          rank: change.rank ?? masteryRank(next),
          notes: change.notes ?? null,
        })
        .onConflictDoUpdate({
          target: [characterSkills.characterId, characterSkills.skillId],
          set: {
            mastery: next,
            rank: change.rank ?? masteryRank(next),
            ...(change.notes !== undefined ? { notes: change.notes } : {}),
            updatedAt: now,
          },
        });
      state.touchedCharacters.add(character.id);
      return;
    }
    case "relationship": {
      const from = await cachedCharacter(tx, campaignId, change.from, state.characters);
      const to = await cachedCharacter(tx, campaignId, change.to, state.characters);
      if (from.id === to.id)
        throw badRequest("A character cannot have a relationship with itself.");
      const existing = await tx
        .select()
        .from(relationships)
        .where(
          and(
            eq(relationships.campaignId, campaignId),
            eq(relationships.fromCharacterId, from.id),
            eq(relationships.toCharacterId, to.id),
          ),
        )
        .orderBy(asc(relationships.createdAt));
      if (!change.kind && existing.length > 1) {
        throw badRequest("Provide kind; this character pair has more than one relationship.");
      }
      const current = change.kind
        ? existing.find((relationship) => relationship.kind === change.kind)
        : existing[0];
      const kind = change.kind ?? current?.kind ?? "acquaintance";
      const affinity = clamp(
        change.affinity ?? (current?.affinity ?? 0) + (change.affinityDelta ?? 0),
        -100,
        100,
      );
      const trust = clamp(change.trust ?? (current?.trust ?? 0) + (change.trustDelta ?? 0), 0, 100);
      await tx
        .insert(relationships)
        .values({
          campaignId,
          fromCharacterId: from.id,
          toCharacterId: to.id,
          kind,
          affinity,
          trust,
          notes: change.notes ?? current?.notes ?? null,
        })
        .onConflictDoUpdate({
          target: [
            relationships.campaignId,
            relationships.fromCharacterId,
            relationships.toCharacterId,
            relationships.kind,
          ],
          set: {
            affinity,
            trust,
            ...(change.notes !== undefined ? { notes: change.notes } : {}),
            updatedAt: now,
          },
        });
      state.touchedCharacters.add(from.id);
      state.touchedCharacters.add(to.id);
      return;
    }
    case "factionReputation": {
      const faction = await cachedFaction(tx, campaignId, change.faction, state.factions);
      const character = await cachedCharacter(tx, campaignId, change.character, state.characters);
      const [current] = await tx
        .select()
        .from(factionReputation)
        .where(
          and(
            eq(factionReputation.factionId, faction.id),
            eq(factionReputation.characterId, character.id),
          ),
        )
        .limit(1);
      const standing = clamp(
        change.standing ?? (current?.standing ?? 0) + (change.standingDelta ?? 0),
        -100,
        100,
      );
      await tx
        .insert(factionReputation)
        .values({
          factionId: faction.id,
          characterId: character.id,
          standing,
          title: change.title ?? current?.title ?? null,
          notes: change.notes ?? current?.notes ?? null,
        })
        .onConflictDoUpdate({
          target: [factionReputation.factionId, factionReputation.characterId],
          set: {
            standing,
            ...(change.title !== undefined ? { title: change.title } : {}),
            ...(change.notes !== undefined ? { notes: change.notes } : {}),
            updatedAt: now,
          },
        });
      state.touchedCharacters.add(character.id);
      state.touchedFactions.add(faction.id);
      return;
    }
    case "faction": {
      const faction = await cachedFaction(tx, campaignId, change.faction, state.factions);
      const [current] = await tx
        .select()
        .from(factions)
        .where(eq(factions.id, faction.id))
        .limit(1);
      if (!current) throw badRequest(`Faction "${change.faction}" was not found.`);
      const influence = clamp(
        change.influence ?? current.influence + (change.influenceDelta ?? 0),
        0,
        100,
      );
      await tx
        .update(factions)
        .set({
          influence,
          ...(change.status !== undefined ? { status: change.status } : {}),
          ...(change.currentAgenda !== undefined ? { currentAgenda: change.currentAgenda } : {}),
          updatedAt: now,
        })
        .where(eq(factions.id, faction.id));
      return;
    }
    case "characterStatus": {
      const character = await cachedCharacter(tx, campaignId, change.character, state.characters);
      await tx
        .update(characters)
        .set({
          ...(change.status !== undefined ? { status: change.status } : {}),
          ...(change.summary !== undefined ? { summary: change.summary } : {}),
          updatedAt: now,
        })
        .where(eq(characters.id, character.id));
      return;
    }
    case "worldSection": {
      const key = normalizeKey(change.key ?? change.title);
      if (!key) throw badRequest("World section needs a usable key or title.");
      const [existing] = await tx
        .select({ sortOrder: worldSections.sortOrder })
        .from(worldSections)
        .where(and(eq(worldSections.campaignId, campaignId), eq(worldSections.key, key)))
        .limit(1);
      const [maxRow] = await tx
        .select({ value: max(worldSections.sortOrder) })
        .from(worldSections)
        .where(eq(worldSections.campaignId, campaignId));
      const sortOrder = change.sortOrder ?? existing?.sortOrder ?? (maxRow?.value ?? -1) + 1;
      await tx
        .insert(worldSections)
        .values({
          campaignId,
          key,
          title: change.title,
          icon: change.icon ?? null,
          content: change.content,
          sortOrder,
        })
        .onConflictDoUpdate({
          target: [worldSections.campaignId, worldSections.key],
          set: {
            title: change.title,
            ...(change.icon !== undefined ? { icon: change.icon } : {}),
            content: change.content,
            sortOrder,
            updatedAt: now,
          },
        });
      return;
    }
    case "time": {
      await tx
        .update(campaigns)
        .set({
          ...(change.worldYear !== undefined ? { worldYear: change.worldYear } : {}),
          ...(change.worldDateLabel !== undefined ? { worldDateLabel: change.worldDateLabel } : {}),
          ...(change.worldTimeOfDay !== undefined ? { worldTimeOfDay: change.worldTimeOfDay } : {}),
          updatedAt: now,
        })
        .where(eq(campaigns.id, campaignId));
      return;
    }
    default:
      return assertNever(change);
  }
}

function turnFingerprint(input: {
  kind: string;
  title?: string;
  summary: string;
  details?: string;
  worldYear?: number;
  worldDateLabel?: string;
  worldTimeOfDay?: string;
  location?: string;
  importance: number;
  tags: string[];
  participants: string[];
  factions: string[];
  changes: TurnChange[];
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        ...input,
        tags: [...input.tags].sort(),
        participants: [...input.participants].sort(),
        factions: [...input.factions].sort(),
      }),
    )
    .digest("hex");
}

function turnResult(event: typeof events.$inferSelect, deduplicated = false): TurnCommitResult {
  return {
    eventId: event.id,
    summary: event.summary,
    applied: Array.isArray(event.changes) ? event.changes.length : 0,
    updatedAt: event.updatedAt.toISOString(),
    ...(deduplicated ? { deduplicated: true } : {}),
  };
}

export async function commitTurn(
  db: Database,
  input: TurnCommitInput,
  defaultRef?: string,
  options: TurnCommitOptions = {},
): Promise<TurnCommitResult> {
  const parsed = turnCommitInputSchema.parse(input);
  const changesBytes = Buffer.byteLength(JSON.stringify(parsed.changes), "utf8");
  if (changesBytes > 64 * 1024) {
    throw badRequest("Turn changes exceed the 64 KB limit.");
  }
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const title = parsed.title ?? deriveTitleFromSummary(parsed.summary);
  // The campaign reference and clientTurnId are transport details, not turn
  // content. Hashing them would let a retry resolve the same campaign through a
  // slug/id/default and bypass the session/payload fallback.
  const { campaign: _campaign, clientTurnId: _clientTurnId, ...canonicalTurn } = parsed;
  const fingerprint = turnFingerprint({ ...canonicalTurn, title });
  // A short time window makes retries safe even for stateless HTTP clients
  // that cannot provide a session id; longer-lived retries should use
  // clientTurnId.
  const retryWindow = Math.floor(Date.now() / 300_000);
  const idempotencyKey = parsed.clientTurnId
    ? `client:${parsed.clientTurnId}`
    : options.sessionRef
      ? `session:${options.sessionRef}:${fingerprint}`
      : `payload:${fingerprint}:${retryWindow}`;

  const [existing] = await db
    .select()
    .from(events)
    .where(and(eq(events.campaignId, campaign.id), eq(events.idempotencyKey, idempotencyKey)))
    .limit(1);
  if (existing) return turnResult(existing, true);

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
      await lockCampaign(tx, campaign.id);
      const [event] = await tx
        .insert(events)
        .values({
          campaignId: campaign.id,
          kind: parsed.kind,
          title,
          summary: parsed.summary,
          details: parsed.details ?? null,
          worldYear: parsed.worldYear ?? null,
          worldDateLabel: parsed.worldDateLabel ?? null,
          worldTimeOfDay: parsed.worldTimeOfDay ?? null,
          location: parsed.location ?? null,
          importance: parsed.importance,
          tags: parsed.tags,
          changes: parsed.changes,
          sessionRef: options.sessionRef ?? null,
          idempotencyKey,
        })
        .returning({ id: events.id });
      if (!event) throw badRequest("Turn event could not be recorded.");

      if (participants.length > 0) {
        await tx.insert(eventParticipants).values(
          participants.map((participant) => ({
            eventId: event.id,
            characterId: participant.id,
          })),
        );
      }
      if (eventFactionRefs.length > 0) {
        await tx.insert(eventFactions).values(
          eventFactionRefs.map((faction) => ({
            eventId: event.id,
            factionId: faction.id,
          })),
        );
      }

      const state = createTurnState();
      for (const participant of participants) {
        state.characters.set(participant.id, participant);
        state.characters.set(cacheKey(participant.name), participant);
      }
      for (const faction of eventFactionRefs) {
        state.factions.set(faction.id, faction);
        state.factions.set(cacheKey(faction.name), faction);
      }

      for (const change of parsed.changes) {
        await applyChange(tx, campaign.id, change, state);
      }
      await flushTouchedEntities(tx, state);

      await tx
        .update(campaigns)
        .set({ lastPlayedAt: new Date(), updatedAt: new Date() })
        .where(eq(campaigns.id, campaign.id));

      return event.id;
    });
  } catch (error) {
    if (idempotencyKey && isUniqueViolation(error)) {
      const [existing] = await db
        .select()
        .from(events)
        .where(and(eq(events.campaignId, campaign.id), eq(events.idempotencyKey, idempotencyKey)))
        .limit(1);
      if (existing) return turnResult(existing, true);
    }
    throw error;
  }

  const [updated] = await db
    .select({ updatedAt: events.updatedAt })
    .from(events)
    .where(eq(events.id, eventId))
    .limit(1);

  return {
    eventId,
    summary: parsed.summary,
    applied: parsed.changes.length,
    updatedAt: updated?.updatedAt.toISOString() ?? new Date().toISOString(),
  };
}
