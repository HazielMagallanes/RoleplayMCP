import {
  skillAdjustInputSchema,
  skillAssignInputSchema,
  skillCreateInputSchema,
  skillUpdateInputSchema,
  type CharacterSkill,
  type SkillAdjustInput,
  type SkillAssignInput,
  type SkillCreateInput,
  type SkillHolder,
  type SkillPage,
  type SkillUpdateInput,
  type SkillView,
} from "@roleplay/contracts";
import { and, asc, eq, gt, inArray, or } from "drizzle-orm";
import type { Database } from "../db/client.js";
import { lockCampaign } from "../db/locks.js";
import { characterSkills, characters, media, skills } from "../db/schema.js";
import { badRequest, notFound } from "../errors.js";
import { toImageAttribution } from "./media.js";
import { mediaUrl } from "../media/urls.js";
import { resolveCampaign, resolveCharacter, resolveSkill } from "../resolvers.js";
import {
  capRows,
  clamp,
  decodeKeysetCursor,
  encodeKeysetCursor,
  masteryRank,
  previewText,
} from "../utils.js";

export type { SkillHolder, SkillView };

function mapHolder(row: {
  characterId: string;
  characterName: string;
  mastery: number;
  rank: string | null;
}): SkillHolder {
  return row;
}

export async function createSkill(
  db: Database,
  input: SkillCreateInput,
  defaultRef?: string,
): Promise<SkillView> {
  const parsed = skillCreateInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const [row] = await db
    .insert(skills)
    .values({
      campaignId: campaign.id,
      name: parsed.name,
      description: parsed.description ?? null,
      category: parsed.category ?? null,
      icon: parsed.icon,
    })
    .returning();
  if (!row) throw badRequest("Skill could not be created.");
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    category: row.category,
    description: row.description,
    imageUrl: mediaUrl(row.imageId, "card"),
    imageAttribution: null,
    holders: [],
  };
}

export async function updateSkill(
  db: Database,
  input: SkillUpdateInput,
  defaultRef?: string,
): Promise<SkillView> {
  const parsed = skillUpdateInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const skill = await resolveSkill(db, campaign.id, parsed.skill);
  const [row] = await db
    .update(skills)
    .set({
      ...(parsed.name !== undefined ? { name: parsed.name } : {}),
      ...(parsed.description !== undefined ? { description: parsed.description } : {}),
      ...(parsed.category !== undefined ? { category: parsed.category } : {}),
      ...(parsed.icon !== undefined ? { icon: parsed.icon } : {}),
      updatedAt: new Date(),
    })
    .where(eq(skills.id, skill.id))
    .returning();
  if (!row) throw notFound("Skill", parsed.skill);
  const views = await getSkillViews(db, campaign.id, [row.id]);
  const view = views[0];
  if (!view) throw notFound("Skill", parsed.skill);
  return view;
}

export async function getSkillViews(
  db: Database,
  campaignId: string,
  skillIds?: string[],
  limit = 200,
  options: { maxTextChars?: number } = {},
): Promise<SkillView[]> {
  const conditions = [eq(skills.campaignId, campaignId)];
  if (skillIds) {
    if (skillIds.length === 0) return [];
    conditions.push(inArray(skills.id, skillIds));
  }
  const rows = await db
    .select()
    .from(skills)
    .where(and(...conditions))
    .orderBy(asc(skills.name), asc(skills.id))
    .limit(Math.min(Math.max(limit, 1), 200));
  if (rows.length === 0) return [];
  const imageIds = rows
    .map((row) => row.imageId)
    .filter((imageId): imageId is string => Boolean(imageId));
  const [holderRowsRaw, imageRows] = await Promise.all([
    db
      .select({
        skillId: characterSkills.skillId,
        characterId: characters.id,
        characterName: characters.name,
        mastery: characterSkills.mastery,
        rank: characterSkills.rank,
      })
      .from(characterSkills)
      .innerJoin(characters, eq(characters.id, characterSkills.characterId))
      .where(
        inArray(
          characterSkills.skillId,
          rows.map((row) => row.id),
        ),
      )
      .orderBy(asc(characters.name), asc(characterSkills.skillId))
      .limit(5001),
    imageIds.length > 0
      ? db.select().from(media).where(inArray(media.id, imageIds))
      : Promise.resolve([]),
  ]);
  const imageById = new Map(imageRows.map((row) => [row.id, row]));
  const holderRows = holderRowsRaw.slice(0, 5000);
  const holderTruncated = holderRowsRaw.length > 5000;
  return rows.map((row) => {
    const truncated: string[] = holderTruncated ? ["holders"] : [];
    const description =
      options.maxTextChars === undefined
        ? row.description
        : previewText(row.description, options.maxTextChars);
    if (description !== row.description) truncated.push("description");
    return {
      id: row.id,
      name: row.name,
      icon: row.icon,
      category: row.category,
      description,
      imageUrl: mediaUrl(row.imageId, "card"),
      imageAttribution: toImageAttribution(row.imageId ? imageById.get(row.imageId) : undefined),
      holders: holderRows
        .filter((holder) => holder.skillId === row.id)
        .map((holder) => mapHolder(holder)),
      ...(truncated.length > 0 ? { truncated } : {}),
    };
  });
}

export async function listSkillPage(
  db: Database,
  campaignRef?: string,
  defaultRef?: string,
  limit = 50,
  cursorValue?: string,
): Promise<SkillPage> {
  const campaign = await resolveCampaign(db, campaignRef, defaultRef);
  const bounded = Math.min(Math.max(limit, 1), 200);
  const conditions = [eq(skills.campaignId, campaign.id)];
  const cursor = cursorValue ? decodeKeysetCursor(cursorValue) : null;
  if (cursorValue && !cursor) throw badRequest("Invalid cursor.");
  if (cursor) {
    conditions.push(
      or(
        gt(skills.name, cursor.name),
        and(eq(skills.name, cursor.name), gt(skills.id, cursor.id)),
      )!,
    );
  }
  const rows = await db
    .select({ id: skills.id, name: skills.name })
    .from(skills)
    .where(and(...conditions))
    .orderBy(asc(skills.name), asc(skills.id))
    .limit(bounded + 1);
  const hasMore = rows.length > bounded;
  const pageRows = hasMore ? rows.slice(0, bounded) : rows;
  const views = await getSkillViews(
    db,
    campaign.id,
    pageRows.map((row) => row.id),
    200,
    { maxTextChars: 4_000 },
  );
  const last = pageRows.at(-1);
  return {
    items: views,
    nextCursor: hasMore && last ? encodeKeysetCursor(last) : null,
  };
}

export async function getCharacterSkills(
  db: Database,
  characterId: string,
  truncated: string[] = [],
): Promise<CharacterSkill[]> {
  const rows = await db
    .select({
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
    .where(eq(characterSkills.characterId, characterId))
    .orderBy(asc(skills.name))
    .limit(501);
  return capRows(rows, 500, "skills", truncated).map((row) => ({
    skillId: row.skillId,
    name: row.name,
    icon: row.icon,
    category: row.category,
    description: row.description,
    mastery: row.mastery,
    rank: row.rank,
    notes: row.notes,
    imageUrl: mediaUrl(row.imageId, "card"),
  }));
}

async function getCharacterSkill(
  db: Database,
  characterId: string,
  skillId: string,
): Promise<CharacterSkill> {
  const [row] = await db
    .select({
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
    .where(and(eq(characterSkills.characterId, characterId), eq(characterSkills.skillId, skillId)))
    .limit(1);
  if (!row) throw badRequest("Skill assignment could not be read.");
  return {
    skillId: row.skillId,
    name: row.name,
    icon: row.icon,
    category: row.category,
    description: row.description,
    mastery: row.mastery,
    rank: row.rank,
    notes: row.notes,
    imageUrl: mediaUrl(row.imageId, "card"),
  };
}

async function mutateSkill(
  db: Database,
  campaignId: string,
  characterId: string,
  skillId: string,
  mode: "set" | "adjust",
  amount: number,
  rank: string | null | undefined,
  notes: string | null | undefined,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCampaign(tx, campaignId);
    const [existing] = await tx
      .select()
      .from(characterSkills)
      .where(
        and(eq(characterSkills.characterId, characterId), eq(characterSkills.skillId, skillId)),
      )
      .limit(1);
    const base = existing?.mastery ?? 0;
    const next = clamp(mode === "set" ? amount : base + amount, 0, 100);
    await tx
      .insert(characterSkills)
      .values({
        characterId,
        skillId,
        mastery: next,
        rank: rank ?? masteryRank(next),
        notes: notes ?? null,
      })
      .onConflictDoUpdate({
        target: [characterSkills.characterId, characterSkills.skillId],
        set: {
          mastery: next,
          rank: rank ?? masteryRank(next),
          ...(notes !== undefined ? { notes } : {}),
          updatedAt: new Date(),
        },
      });
    await tx
      .update(characters)
      .set({ updatedAt: new Date() })
      .where(eq(characters.id, characterId));
  });
}

export async function assignSkill(
  db: Database,
  input: SkillAssignInput,
  defaultRef?: string,
): Promise<CharacterSkill> {
  const parsed = skillAssignInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const character = await resolveCharacter(db, campaign.id, parsed.character);
  const skill = await resolveSkill(db, campaign.id, parsed.skill);
  await mutateSkill(
    db,
    campaign.id,
    character.id,
    skill.id,
    "set",
    parsed.mastery,
    parsed.rank,
    parsed.notes,
  );
  return getCharacterSkill(db, character.id, skill.id);
}

export async function adjustSkill(
  db: Database,
  input: SkillAdjustInput,
  defaultRef?: string,
): Promise<CharacterSkill> {
  const parsed = skillAdjustInputSchema.parse(input);
  const campaign = await resolveCampaign(db, parsed.campaign, defaultRef);
  const character = await resolveCharacter(db, campaign.id, parsed.character);
  const skill = await resolveSkill(db, campaign.id, parsed.skill);
  await mutateSkill(
    db,
    campaign.id,
    character.id,
    skill.id,
    "adjust",
    parsed.delta,
    parsed.rank,
    parsed.notes,
  );
  return getCharacterSkill(db, character.id, skill.id);
}
