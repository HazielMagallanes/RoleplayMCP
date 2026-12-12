import { z } from "zod";
import { campaignSummarySchema } from "./campaign.js";
import { characterSummarySchema } from "./character.js";
import { idSchema } from "./common.js";
import { eventSchema } from "./event.js";
import { factionSummarySchema } from "./faction.js";
import { imageAttributionSchema } from "./image.js";
import { inventoryEntrySchema } from "./item.js";
import { relationshipSchema } from "./relationship.js";
import { characterSkillSchema } from "./skill.js";
import { characterStatSchema } from "./stats.js";
import { paletteSchema } from "./theme.js";
import { worldSectionSchema } from "./world.js";

export const characterFactionSchema = z.object({
  factionId: idSchema,
  name: z.string(),
  rank: z.string().nullable(),
  status: z.enum(["active", "former"]),
});

export type CharacterFaction = z.output<typeof characterFactionSchema>;

export const characterDetailSchema = characterSummarySchema.extend({
  description: z.string().nullable(),
  personality: z.string().nullable(),
  backstory: z.string().nullable(),
  appearance: z.string().nullable(),
  imageAttribution: imageAttributionSchema.nullable(),
  stats: z.array(characterStatSchema),
  skills: z.array(characterSkillSchema),
  inventory: z.array(inventoryEntrySchema),
  relationships: z.array(relationshipSchema),
  factions: z.array(characterFactionSchema),
  events: z.array(eventSchema),
  createdAt: z.string(),
  /** Child collections that hit the server-side response cap. */
  truncated: z.array(z.string()).optional(),
});

export type CharacterDetail = z.output<typeof characterDetailSchema>;

export const itemHolderSchema = z.object({
  characterId: idSchema,
  characterName: z.string(),
  quantity: z.number().int(),
  equipped: z.boolean(),
});

export const itemViewSchema = z.object({
  id: idSchema,
  name: z.string(),
  icon: z.string(),
  type: z.string().nullable(),
  rarity: z.string(),
  description: z.string().nullable(),
  lore: z.string().nullable(),
  modifiers: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  imageUrl: z.string().nullable(),
  imageAttribution: imageAttributionSchema.nullable(),
  holders: z.array(itemHolderSchema),
  truncated: z.array(z.string()).optional(),
});

export type ItemView = z.output<typeof itemViewSchema>;

export const skillHolderSchema = z.object({
  characterId: idSchema,
  characterName: z.string(),
  mastery: z.number().int(),
  rank: z.string().nullable(),
});

export const skillViewSchema = z.object({
  id: idSchema,
  name: z.string(),
  icon: z.string(),
  category: z.string().nullable(),
  description: z.string().nullable(),
  imageUrl: z.string().nullable(),
  imageAttribution: imageAttributionSchema.nullable(),
  holders: z.array(skillHolderSchema),
  truncated: z.array(z.string()).optional(),
});

export type SkillHolder = z.output<typeof skillHolderSchema>;
export type SkillView = z.output<typeof skillViewSchema>;

export const factionMemberSchema = z.object({
  characterId: idSchema,
  characterName: z.string(),
  rank: z.string().nullable(),
  status: z.enum(["active", "former"]),
  notes: z.string().nullable(),
});

export const factionRelationSchema = z.object({
  id: idSchema,
  fromFactionId: idSchema,
  fromName: z.string(),
  toFactionId: idSchema,
  toName: z.string(),
  kind: z.string(),
  affinity: z.number().int(),
  notes: z.string().nullable(),
});

export const factionReputationSchema = z.object({
  characterId: idSchema,
  characterName: z.string(),
  standing: z.number().int(),
  title: z.string().nullable(),
  notes: z.string().nullable(),
});

export const factionDetailSchema = factionSummarySchema.extend({
  description: z.string().nullable(),
  ideology: z.string().nullable(),
  goals: z.string().nullable(),
  currentAgenda: z.string().nullable(),
  resources: z.string().nullable(),
  headquarters: z.string().nullable(),
  tags: z.array(z.string()),
  importance: z.number().int(),
  imageAttribution: imageAttributionSchema.nullable(),
  members: z.array(factionMemberSchema),
  relations: z.array(factionRelationSchema),
  reputations: z.array(factionReputationSchema),
  /** Child collections that hit the server-side response cap. */
  truncated: z.array(z.string()).optional(),
});

export type FactionMember = z.output<typeof factionMemberSchema>;
export type FactionRelation = z.output<typeof factionRelationSchema>;
export type FactionReputation = z.output<typeof factionReputationSchema>;
export type FactionDetail = z.output<typeof factionDetailSchema>;

export const campaignDetailSchema = campaignSummarySchema.extend({
  theme: paletteSchema,
  description: z.string().nullable(),
  storySoFar: z.string().nullable(),
});

export type CampaignDetail = z.output<typeof campaignDetailSchema>;

export const overviewCountsSchema = z.object({
  characters: z.number().int(),
  events: z.number().int(),
  factions: z.number().int(),
  items: z.number().int(),
  skills: z.number().int(),
});

export const campaignOverviewSchema = z.object({
  campaign: campaignDetailSchema,
  sections: z.array(worldSectionSchema),
  playerCharacters: z.array(characterSummarySchema),
  keyNpcs: z.array(characterSummarySchema),
  factions: z.array(factionSummarySchema),
  recentEvents: z.array(eventSchema),
  counts: overviewCountsSchema,
  /** Overview collections that were shortened for the home read model. */
  truncated: z.array(z.string()).optional(),
});

export type CampaignOverview = z.output<typeof campaignOverviewSchema>;

export const characterPageSchema = z.object({
  items: z.array(characterSummarySchema),
  nextCursor: z.string().nullable(),
});

export const eventPageSchema = z.object({
  items: z.array(eventSchema),
  nextCursor: z.string().nullable(),
  truncated: z.array(z.string()).optional(),
});

export type CharacterPage = z.output<typeof characterPageSchema>;
export type EventPage = z.output<typeof eventPageSchema>;

export const itemPageSchema = z.object({
  items: z.array(itemViewSchema),
  nextCursor: z.string().nullable(),
});

export const skillPageSchema = z.object({
  items: z.array(skillViewSchema),
  nextCursor: z.string().nullable(),
});

export const factionPageSchema = z.object({
  items: z.array(factionSummarySchema),
  nextCursor: z.string().nullable(),
});

export type ItemPage = z.output<typeof itemPageSchema>;
export type SkillPage = z.output<typeof skillPageSchema>;
export type FactionPage = z.output<typeof factionPageSchema>;
