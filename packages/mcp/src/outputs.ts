import {
  campaignDetailSchema,
  campaignSummarySchema,
  characterDetailSchema,
  characterPageSchema,
  characterSkillSchema,
  characterStatSchema,
  characterSummarySchema,
  eventPageSchema,
  eventSchema,
  factionDetailSchema,
  factionMemberSchema,
  factionRelationSchema,
  factionReputationSchema,
  factionSummarySchema,
  idSchema,
  imageInfoSchema,
  inventoryEntrySchema,
  itemPageSchema,
  itemViewSchema,
  overviewCountsSchema,
  relationshipSchema,
  skillViewSchema,
  statIntegerOutputSchema,
  worldSectionSchema,
} from "@roleplay/contracts";
import { z } from "zod";

const imageActionSchema = z
  .object({
    status: z.enum(["assigned", "placeholder_pc", "missing"]),
    imageUrl: z.string().optional(),
    suggestedQuery: z.string().optional(),
    attachWith: z.string().optional(),
    note: z.string().optional(),
  })
  .passthrough();

const statDefinitionViewSchema = z.object({
  id: idSchema,
  key: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  category: z.string().nullable(),
  minValue: statIntegerOutputSchema,
  maxValue: statIntegerOutputSchema,
  defaultValue: statIntegerOutputSchema,
  sortOrder: z.number().int(),
});

const factionMemberViewSchema = factionMemberSchema;
const factionRelationViewSchema = factionRelationSchema;
const factionReputationViewSchema = factionReputationSchema;

const campaignContextSchema = z.object({
  campaign: campaignDetailSchema,
  worldSections: z.array(worldSectionSchema),
  playerCharacters: z.array(characterDetailSchema),
  keyNpcs: z.array(characterSummarySchema),
  factions: z.array(factionSummarySchema),
  recentEvents: z.array(eventSchema),
  latestTurn: eventSchema.nullable(),
  counts: overviewCountsSchema,
  truncated: z.array(z.string()).optional(),
});

const turnCommitResultSchema = z.object({
  eventId: idSchema,
  summary: z.string(),
  applied: z.number().int(),
  updatedAt: z.string(),
  deduplicated: z.boolean().optional(),
});

/**
 * Per-tool output contracts. Keeping them here avoids duplicating result
 * envelopes in every registration while still giving MCP clients real field
 * discovery and validation.
 */
export const toolOutputSchemas: Record<string, z.ZodType> = {
  campaign_create: campaignDetailSchema,
  campaign_list: z.object({
    campaigns: z.array(campaignSummarySchema),
    truncated: z.array(z.string()).optional(),
  }),
  campaign_update: campaignDetailSchema,
  campaign_context: campaignContextSchema,
  campaign_set_theme: campaignDetailSchema,
  world_time_set: campaignDetailSchema,
  world_get: z.object({
    sections: z.array(worldSectionSchema),
    truncated: z.array(z.string()).optional(),
  }),
  world_set_section: worldSectionSchema,
  character_create: z.object({ character: characterDetailSchema, imageAction: imageActionSchema }),
  character_get: z.object({ character: characterDetailSchema, imageAction: imageActionSchema }),
  character_update: z.object({ character: characterDetailSchema, imageAction: imageActionSchema }),
  character_list: characterPageSchema,
  relationship_set: relationshipSchema,
  relationship_list: z.object({
    relationships: z.array(relationshipSchema),
    nextCursor: z.string().nullable(),
  }),
  event_record: eventSchema,
  event_list: eventPageSchema,
  event_update: eventSchema,
  stats_define: z.object({ definitions: z.array(statDefinitionViewSchema) }),
  stats_set: z.object({ stats: z.array(characterStatSchema) }),
  stats_adjust: z.object({ stats: z.array(characterStatSchema) }),
  skill_create: z.object({ skill: skillViewSchema, imageAction: imageActionSchema }),
  skill_update: skillViewSchema,
  skill_list: z.object({ skills: z.array(skillViewSchema), nextCursor: z.string().nullable() }),
  skill_assign: characterSkillSchema,
  skill_adjust: characterSkillSchema,
  item_create: z.object({ item: itemViewSchema, imageAction: imageActionSchema }),
  item_update: itemViewSchema,
  item_list: itemPageSchema,
  inventory_add: z.object({ inventory: z.array(inventoryEntrySchema) }),
  inventory_remove: z.object({ inventory: z.array(inventoryEntrySchema) }),
  inventory_list: z.object({
    character: z.string(),
    inventory: z.array(inventoryEntrySchema),
    truncated: z.array(z.string()).optional(),
  }),
  faction_create: z.object({ faction: factionDetailSchema, imageAction: imageActionSchema }),
  faction_update: factionDetailSchema,
  faction_get: z.object({ faction: factionDetailSchema, events: z.array(eventSchema) }),
  faction_list: z.object({
    factions: z.array(factionSummarySchema),
    nextCursor: z.string().nullable(),
  }),
  faction_member_set: factionMemberViewSchema,
  faction_relation_set: factionRelationViewSchema,
  faction_reputation_set: factionReputationViewSchema,
  image_attach: z.object({ image: imageInfoSchema }),
  image_remove: z.object({ ok: z.literal(true) }),
  turn_commit: turnCommitResultSchema,
};
