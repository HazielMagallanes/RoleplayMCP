import { z } from "zod";

export const MAX_STAT_VALUE = 1_000_000;

export const statDefinitionInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  key: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-z][a-z0-9_]*$/, "Use lowercase letters, numbers and underscores"),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(2_000).optional(),
  category: z.string().trim().max(60).optional(),
  minValue: z.number().int().min(-MAX_STAT_VALUE).max(MAX_STAT_VALUE).default(0),
  maxValue: z.number().int().min(-MAX_STAT_VALUE).max(MAX_STAT_VALUE).default(100),
  defaultValue: z.number().int().min(-MAX_STAT_VALUE).max(MAX_STAT_VALUE).default(0),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});

const statTargetFields = {
  key: z.string().trim().min(1).max(40),
  maxValue: z.number().int().min(-MAX_STAT_VALUE).max(MAX_STAT_VALUE).nullable().optional(),
  notes: z.string().trim().max(2_000).nullable().optional(),
};

export const statValueSetInputSchema = z.object({
  ...statTargetFields,
  value: z.number().int().min(-MAX_STAT_VALUE).max(MAX_STAT_VALUE),
});

export const statValueAdjustInputSchema = z.object({
  ...statTargetFields,
  delta: z.number().int().min(-MAX_STAT_VALUE).max(MAX_STAT_VALUE),
});

export const statsSetInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  character: z.string().trim().min(1).max(200),
  stats: z.array(statValueSetInputSchema).min(1).max(50),
});

export const statsAdjustInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  character: z.string().trim().min(1).max(200),
  stats: z.array(statValueAdjustInputSchema).min(1).max(50),
});

export const characterStatSchema = z.object({
  key: z.string(),
  name: z.string(),
  value: z.number().int(),
  maxValue: z.number().int().nullable(),
  minValue: z.number().int(),
  category: z.string().nullable(),
  description: z.string().nullable(),
  sortOrder: z.number().int(),
});

export type StatDefinitionInput = z.input<typeof statDefinitionInputSchema>;
export type StatValueSetInput = z.input<typeof statValueSetInputSchema>;
export type StatsSetInput = z.input<typeof statsSetInputSchema>;
export type StatsAdjustInput = z.input<typeof statsAdjustInputSchema>;
export type CharacterStat = z.output<typeof characterStatSchema>;
