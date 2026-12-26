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
import { resolveStatChange } from "../stat-rules.js";
import { capRows } from "../utils.js";

export interface StatDefinitionView {
  id: string;
  key: string;
  name: string;
  description: string | null;
  category: string | null;
  minValue: string;
  maxValue: string;
  defaultValue: string;
  sortOrder: number;
}

export async function defineStats(
  db: Database,
  inputs: StatDefinitionInput[],
  defaultRef?: string,
): Promise<StatDefinitionView[]> {
  if (inputs.length === 0) throw badRequest("Provide at least one stat definition.");
  const parsed = inputs.map((input) => statDefinitionInputSchema.parse(input));
  const campaignRefs = [
    ...new Set(
      parsed.map((definition) => definition.campaign).filter((ref): ref is string => Boolean(ref)),
    ),
  ];
  const resolvedCampaigns = await Promise.all(
    campaignRefs.map((ref) => resolveCampaign(db, ref, defaultRef)),
  );
  if (new Set(resolvedCampaigns.map((resolved) => resolved.id)).size > 1) {
    throw badRequest("All stat definitions in one batch must belong to the same campaign.");
  }
  const campaign = resolvedCampaigns[0] ?? (await resolveCampaign(db, undefined, defaultRef));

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
      const minValue =
        definition.minValue !== undefined
          ? BigInt(definition.minValue)
          : (existing?.minValue ?? 0n);
      const maxValue =
        definition.maxValue !== undefined
          ? BigInt(definition.maxValue)
          : (existing?.maxValue ?? 100n);
      const defaultValue =
        definition.defaultValue !== undefined
          ? BigInt(definition.defaultValue)
          : (existing?.defaultValue ?? 0n);
      const sortOrder = definition.sortOrder ?? existing?.sortOrder ?? 0;

      if (minValue > maxValue) {
        throw badRequest(`Stat "${definition.key}" has minValue greater than maxValue.`);
      }
      if (defaultValue < minValue || defaultValue > maxValue) {
        throw badRequest(`Stat "${definition.key}" has a default value outside its range.`);
      }

      if (existing && (existing.minValue !== minValue || existing.maxValue !== maxValue)) {
        const [outside] = await tx
          .select({ characterId: characterStats.characterId })
          .from(characterStats)
          .where(
            and(
              eq(characterStats.statId, existing.id),
              or(lt(characterStats.value, minValue), gt(characterStats.value, maxValue)),
            ),
          )
          .limit(1);
        if (outside) {
          throw badRequest(
            `Stat "${definition.key}" has existing character values outside the new ${minValue}..${maxValue} range.`,
          );
        }
        // Per-character max bars cannot exceed the definition range. Repair
        // legacy rows when the definition maximum shrinks.
        await tx
          .update(characterStats)
          .set({ maxValue, updatedAt: new Date() })
          .where(
            and(eq(characterStats.statId, existing.id), gt(characterStats.maxValue, maxValue)),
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
          minValue,
          maxValue,
          defaultValue,
          sortOrder,
        })
        .onConflictDoUpdate({
          target: [statDefinitions.campaignId, statDefinitions.key],
          set: {
            name: definition.name,
            ...(definition.description !== undefined
              ? { description: definition.description }
              : {}),
            ...(definition.category !== undefined ? { category: definition.category } : {}),
            minValue,
            maxValue,
            defaultValue,
            sortOrder,
            updatedAt: new Date(),
          },
        })
        .returning();
      existingByKey.set(definition.key, row!);
      results.push({
        id: row!.id,
        key: row!.key,
        name: row!.name,
        description: row!.description,
        category: row!.category,
        minValue: row!.minValue.toString(),
        maxValue: row!.maxValue.toString(),
        defaultValue: row!.defaultValue.toString(),
        sortOrder: row!.sortOrder,
      });
    }
    return results;
  });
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
    value: (row.value ?? row.defaultValue).toString(),
    maxValue:
      row.characterMax === null || row.characterMax === undefined
        ? null
        : (row.characterMax < row.maxValue ? row.characterMax : row.maxValue).toString(),
    minValue: row.minValue.toString(),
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
      value: bigint;
      maxValue: bigint | null | undefined;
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
      const change =
        "value" in entry ? { value: BigInt(entry.value) } : { delta: BigInt(entry.delta) };
      const resolved = resolveStatChange(entry.key, definition, current, {
        ...change,
        ...(entry.maxValue !== undefined
          ? { maxValue: entry.maxValue === null ? null : BigInt(entry.maxValue) }
          : {}),
      });
      updates.push({
        statId: definition.id,
        value: resolved.value,
        maxValue: resolved.maxValue,
        writeMaxValue: resolved.writeMaxValue,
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
