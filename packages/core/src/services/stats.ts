import {
  statDefinitionInputSchema,
  statsAdjustInputSchema,
  statsSetInputSchema,
  type CharacterStat,
  type StatDefinitionInput,
  type StatsAdjustInput,
  type StatsSetInput,
} from "@roleplay/contracts";
import { and, asc, eq, gt, lt, or } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { lockCampaign } from "../db/locks.js";
import { characterStats, characters, statDefinitions } from "../db/schema.js";
import { badRequest, notFound } from "../errors.js";
import { resolveCampaign, resolveCharacter } from "../resolvers.js";
import { capRows, clamp } from "../utils.js";

export interface StatDefinitionView {
  id: string;
  key: string;
  name: string;
  description: string | null;
  category: string | null;
  minValue: number;
  maxValue: number;
  defaultValue: number;
  sortOrder: number;
}

export async function defineStats(
  db: Database,
  inputs: StatDefinitionInput[],
  defaultRef?: string,
): Promise<StatDefinitionView[]> {
  if (inputs.length === 0) throw badRequest("Provide at least one stat definition.");
  const parsed = inputs.map((input) => statDefinitionInputSchema.parse(input));
  const campaign = await resolveCampaign(db, parsed[0]?.campaign, defaultRef);
  for (const definition of parsed) {
    if (definition.minValue > definition.maxValue) {
      throw badRequest(`Stat "${definition.key}" has minValue greater than maxValue.`);
    }
    if (
      definition.defaultValue < definition.minValue ||
      definition.defaultValue > definition.maxValue
    ) {
      throw badRequest(`Stat "${definition.key}" has a default value outside its range.`);
    }
  }

  return db.transaction(async (tx) => {
    // Range validation and character-value repair must not race a concurrent
    // stats/turn write for the same campaign.
    await lockCampaign(tx, campaign.id);
    const existingRows = await tx
      .select()
      .from(statDefinitions)
      .where(eq(statDefinitions.campaignId, campaign.id));
    const existingByKey = new Map(existingRows.map((row) => [row.key, row]));

    const results: StatDefinitionView[] = [];
    for (const definition of parsed) {
      const existing = existingByKey.get(definition.key);
      if (
        existing &&
        (existing.minValue !== definition.minValue || existing.maxValue !== definition.maxValue)
      ) {
        const [outside] = await tx
          .select({ characterId: characterStats.characterId })
          .from(characterStats)
          .where(
            and(
              eq(characterStats.statId, existing.id),
              or(
                lt(characterStats.value, definition.minValue),
                gt(characterStats.value, definition.maxValue),
              ),
            ),
          )
          .limit(1);
        if (outside) {
          throw badRequest(
            `Stat "${definition.key}" has existing character values outside the new ${definition.minValue}..${definition.maxValue} range.`,
          );
        }
        // Per-character max bars cannot exceed the definition range. Repair
        // legacy rows when the definition maximum shrinks.
        await tx
          .update(characterStats)
          .set({ maxValue: definition.maxValue, updatedAt: new Date() })
          .where(
            and(
              eq(characterStats.statId, existing.id),
              gt(characterStats.maxValue, definition.maxValue),
            ),
          );
      }

      const [row] = await tx
        .insert(statDefinitions)
        .values({
          campaignId: campaign.id,
          key: definition.key,
          name: definition.name,
          description: definition.description ?? null,
          category: definition.category ?? null,
          minValue: definition.minValue,
          maxValue: definition.maxValue,
          defaultValue: definition.defaultValue,
          sortOrder: definition.sortOrder,
        })
        .onConflictDoUpdate({
          target: [statDefinitions.campaignId, statDefinitions.key],
          set: {
            name: definition.name,
            description: definition.description ?? null,
            category: definition.category ?? null,
            minValue: definition.minValue,
            maxValue: definition.maxValue,
            defaultValue: definition.defaultValue,
            sortOrder: definition.sortOrder,
            updatedAt: new Date(),
          },
        })
        .returning();
      if (!row) throw badRequest(`Stat "${definition.key}" could not be saved.`);
      existingByKey.set(definition.key, row);
      results.push({
        id: row.id,
        key: row.key,
        name: row.name,
        description: row.description,
        category: row.category,
        minValue: row.minValue,
        maxValue: row.maxValue,
        defaultValue: row.defaultValue,
        sortOrder: row.sortOrder,
      });
    }
    return results;
  });
}

export async function listStatDefinitions(
  db: Database,
  campaignRef?: string,
  defaultRef?: string,
  truncated: string[] = [],
): Promise<StatDefinitionView[]> {
  const campaign = await resolveCampaign(db, campaignRef, defaultRef);
  const rows = await db
    .select()
    .from(statDefinitions)
    .where(eq(statDefinitions.campaignId, campaign.id))
    .orderBy(asc(statDefinitions.sortOrder), asc(statDefinitions.name))
    .limit(501);
  return capRows(rows, 500, "statDefinitions", truncated).map((row) => ({
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    category: row.category,
    minValue: row.minValue,
    maxValue: row.maxValue,
    defaultValue: row.defaultValue,
    sortOrder: row.sortOrder,
  }));
}

export async function getCharacterStats(
  db: Database,
  campaignId: string,
  characterId: string,
  truncated: string[] = [],
): Promise<CharacterStat[]> {
  const rows = await db
    .select({
      key: statDefinitions.key,
      name: statDefinitions.name,
      minValue: statDefinitions.minValue,
      maxValue: statDefinitions.maxValue,
      defaultValue: statDefinitions.defaultValue,
      category: statDefinitions.category,
      description: statDefinitions.description,
      sortOrder: statDefinitions.sortOrder,
      value: characterStats.value,
      characterMax: characterStats.maxValue,
    })
    .from(statDefinitions)
    .leftJoin(
      characterStats,
      and(
        eq(characterStats.statId, statDefinitions.id),
        eq(characterStats.characterId, characterId),
      ),
    )
    .where(eq(statDefinitions.campaignId, campaignId))
    .orderBy(asc(statDefinitions.sortOrder), asc(statDefinitions.name))
    .limit(501);

  return capRows(rows, 500, "stats", truncated).map((row) => ({
    key: row.key,
    name: row.name,
    value: row.value ?? row.defaultValue,
    maxValue:
      row.characterMax === null || row.characterMax === undefined
        ? null
        : Math.min(row.characterMax, row.maxValue),
    minValue: row.minValue,
    category: row.category,
    description: row.description,
    sortOrder: row.sortOrder,
  }));
}

async function applyStats(
  db: Database,
  input: StatsSetInput | StatsAdjustInput,
  mode: "set" | "adjust",
  defaultRef?: string,
): Promise<CharacterStat[]> {
  const parsed = (mode === "set" ? statsSetInputSchema : statsAdjustInputSchema).parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const character = await resolveCharacter(db, campaign.id, parsed.character);

  await db.transaction(async (tx) => {
    await lockCampaign(tx, campaign.id);

    const definitions = await tx
      .select()
      .from(statDefinitions)
      .where(eq(statDefinitions.campaignId, campaign.id));
    const byKey = new Map(definitions.map((definition) => [definition.key, definition]));
    const currentRows = await tx
      .select()
      .from(characterStats)
      .where(eq(characterStats.characterId, character.id));
    const currentByStat = new Map(currentRows.map((row) => [row.statId, row]));

    const updates: {
      statId: string;
      value: number;
      maxValue: number | null | undefined;
      writeMaxValue: boolean;
      notes: string | null | undefined;
    }[] = [];

    for (const entry of parsed.stats) {
      const definition = byKey.get(entry.key);
      if (!definition) {
        throw notFound(
          "Stat definition",
          `${entry.key} (available: ${definitions.map((item) => item.key).join(", ") || "none"})`,
        );
      }
      const current = currentByStat.get(definition.id);
      const base = current?.value ?? definition.defaultValue;
      if (
        entry.maxValue !== undefined &&
        entry.maxValue !== null &&
        (entry.maxValue < definition.minValue || entry.maxValue > definition.maxValue)
      ) {
        throw badRequest(
          `Stat "${entry.key}" maxValue must be within ${definition.minValue}..${definition.maxValue}.`,
        );
      }
      const effectiveMax =
        entry.maxValue !== undefined
          ? (entry.maxValue ?? definition.maxValue)
          : (current?.maxValue ?? definition.maxValue);
      const requested = "value" in entry ? entry.value : base + entry.delta;
      if (entry.maxValue !== undefined && entry.maxValue !== null && entry.maxValue < requested) {
        throw badRequest(`Stat "${entry.key}" maxValue cannot be below its value.`);
      }
      const next = clamp(
        requested,
        definition.minValue,
        Math.min(definition.maxValue, effectiveMax),
      );
      if (next < definition.minValue || next > definition.maxValue) {
        throw badRequest(
          `Stat "${entry.key}" value ${next} is outside ${definition.minValue}..${definition.maxValue}.`,
        );
      }
      const storedMax =
        entry.maxValue !== undefined
          ? entry.maxValue
          : current?.maxValue !== undefined && current.maxValue !== null
            ? Math.min(definition.maxValue, Math.max(definition.minValue, current.maxValue, next))
            : null;
      updates.push({
        statId: definition.id,
        value: next,
        maxValue: storedMax,
        writeMaxValue: entry.maxValue !== undefined || storedMax !== (current?.maxValue ?? null),
        notes: entry.notes,
      });
    }

    for (const update of updates) {
      await tx
        .insert(characterStats)
        .values({
          characterId: character.id,
          statId: update.statId,
          value: update.value,
          maxValue: update.maxValue ?? null,
          notes: update.notes ?? null,
        })
        .onConflictDoUpdate({
          target: [characterStats.characterId, characterStats.statId],
          set: {
            value: update.value,
            ...(update.writeMaxValue ? { maxValue: update.maxValue } : {}),
            ...(update.notes !== undefined ? { notes: update.notes } : {}),
            updatedAt: new Date(),
          },
        });
    }
    await tx
      .update(characters)
      .set({ updatedAt: new Date() })
      .where(eq(characters.id, character.id));
  });

  return getCharacterStats(db, campaign.id, character.id);
}

export function setCharacterStats(
  db: Database,
  input: StatsSetInput,
  defaultRef?: string,
): Promise<CharacterStat[]> {
  return applyStats(db, input, "set", defaultRef);
}

export function adjustCharacterStats(
  db: Database,
  input: StatsAdjustInput,
  defaultRef?: string,
): Promise<CharacterStat[]> {
  return applyStats(db, input, "adjust", defaultRef);
}
