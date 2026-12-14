import { z } from "zod";
import { idSchema, nameSchema, slugSchema, textSchema } from "./common.js";
import { paletteSchema } from "./theme.js";

export const campaignCreateInputSchema = z.object({
  name: nameSchema,
  slug: slugSchema.optional(),
  system: z.string().trim().max(100).optional(),
  genre: z.string().trim().max(100).optional(),
  tone: z.string().trim().max(120).optional(),
  premise: textSchema,
  description: textSchema,
  worldYear: z.number().int().min(-1_000_000).max(1_000_000).optional(),
  worldDateLabel: z.string().trim().max(200).optional(),
  worldTimeOfDay: z.string().trim().max(80).optional(),
  theme: paletteSchema.partial().optional(),
  autoImagesEnabled: z.boolean().default(true),
});

export const campaignUpdateInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  name: nameSchema.optional(),
  system: z.string().trim().max(100).optional(),
  genre: z.string().trim().max(100).optional(),
  tone: z.string().trim().max(120).optional(),
  premise: textSchema,
  description: textSchema,
  storySoFar: textSchema,
  worldYear: z.number().int().min(-1_000_000).max(1_000_000).optional(),
  worldDateLabel: z.string().trim().max(200).optional(),
  worldTimeOfDay: z.string().trim().max(80).optional(),
});

/** User-only campaign settings. Not exposed through the agent-facing campaign_update tool. */
export const campaignSettingsInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  autoImagesEnabled: z.boolean(),
});

export const worldTimeSetInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  worldYear: z.number().int().min(-1_000_000).max(1_000_000).optional(),
  worldDateLabel: z.string().trim().max(200).optional(),
  worldTimeOfDay: z.string().trim().max(80).optional(),
});

export const campaignSummarySchema = z.object({
  id: idSchema,
  slug: z.string(),
  name: z.string(),
  system: z.string().nullable(),
  genre: z.string().nullable(),
  tone: z.string().nullable(),
  premise: z.string().nullable(),
  worldYear: z.number().int().nullable(),
  worldDateLabel: z.string().nullable(),
  worldTimeOfDay: z.string().nullable(),
  autoImagesEnabled: z.boolean(),
  lastPlayedAt: z.string().nullable(),
  updatedAt: z.string(),
});

/** Shell used by the campaign layout: no large description/story fields. */
export const campaignShellSchema = campaignSummarySchema.extend({
  theme: paletteSchema,
});

export type CampaignCreateInput = z.input<typeof campaignCreateInputSchema>;
export type CampaignUpdateInput = z.input<typeof campaignUpdateInputSchema>;
export type WorldTimeSetInput = z.input<typeof worldTimeSetInputSchema>;
export type CampaignSummary = z.output<typeof campaignSummarySchema>;
export type CampaignShell = z.output<typeof campaignShellSchema>;
