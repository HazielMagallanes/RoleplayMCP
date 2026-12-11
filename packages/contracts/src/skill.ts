import { z } from "zod";
import { idSchema } from "./common.js";

export const skillCreateInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(10_000).optional(),
  category: z.string().trim().max(80).optional(),
  icon: z.string().trim().max(16).default("✦"),
});

export const skillUpdateInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  skill: z.string().trim().min(1),
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(10_000).nullable().optional(),
  category: z.string().trim().max(80).nullable().optional(),
  icon: z.string().trim().max(16).optional(),
});

const skillMutationFields = {
  campaign: z.string().trim().min(1).optional(),
  character: z.string().trim().min(1).max(200),
  skill: z.string().trim().min(1).max(200),
  rank: z.string().trim().max(80).nullable().optional(),
  notes: z.string().trim().max(2_000).nullable().optional(),
};

export const skillAssignInputSchema = z.object({
  ...skillMutationFields,
  mastery: z.number().int().min(0).max(100),
});

export const skillAdjustInputSchema = z.object({
  ...skillMutationFields,
  delta: z.number().int().min(-100).max(100),
});

export const characterSkillSchema = z.object({
  skillId: idSchema,
  name: z.string(),
  icon: z.string(),
  category: z.string().nullable(),
  description: z.string().nullable(),
  mastery: z.number().int(),
  rank: z.string().nullable(),
  notes: z.string().nullable(),
  imageUrl: z.string().nullable(),
});

export type SkillCreateInput = z.input<typeof skillCreateInputSchema>;
export type SkillUpdateInput = z.input<typeof skillUpdateInputSchema>;
export type SkillAssignInput = z.input<typeof skillAssignInputSchema>;
export type SkillAdjustInput = z.input<typeof skillAdjustInputSchema>;
export type CharacterSkill = z.output<typeof characterSkillSchema>;
