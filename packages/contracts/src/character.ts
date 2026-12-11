import { z } from "zod";
import { idSchema, nameSchema, textSchema } from "./common.js";

export const characterRoleSchema = z.enum(["pc", "npc"]);
export const characterStatusSchema = z.string().trim().min(1).max(40);

export const characterCreateInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  name: nameSchema,
  role: characterRoleSchema.default("npc"),
  status: characterStatusSchema.default("alive"),
  summary: z.string().trim().max(500).optional(),
  description: textSchema,
  personality: textSchema,
  backstory: textSchema,
  appearance: textSchema,
  aliases: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  importance: z.number().int().min(1).max(5).default(2),
});

export const characterUpdateInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  character: z.string().trim().min(1),
  name: nameSchema.optional(),
  role: characterRoleSchema.optional(),
  status: characterStatusSchema.optional(),
  summary: z.string().trim().max(500).nullable().optional(),
  description: textSchema,
  personality: textSchema,
  backstory: textSchema,
  appearance: textSchema,
  aliases: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  importance: z.number().int().min(1).max(5).optional(),
});

export const characterSummarySchema = z.object({
  id: idSchema,
  campaignId: idSchema,
  name: z.string(),
  role: characterRoleSchema,
  status: z.string(),
  summary: z.string().nullable(),
  aliases: z.array(z.string()),
  tags: z.array(z.string()),
  importance: z.number().int(),
  imageUrl: z.string().nullable(),
  placeholder: z.enum(["pc_question", "npc_mystery", "none"]),
  relationship: z
    .object({
      kind: z.string(),
      affinity: z.number().int(),
      trust: z.number().int(),
      notes: z.string().nullable(),
    })
    .nullable(),
  updatedAt: z.string(),
});

export type CharacterCreateInput = z.input<typeof characterCreateInputSchema>;
export type CharacterUpdateInput = z.input<typeof characterUpdateInputSchema>;
export type CharacterRole = z.output<typeof characterRoleSchema>;
export type CharacterSummary = z.output<typeof characterSummarySchema>;
