import { z } from "zod";
import { idSchema } from "./common.js";

export const worldSectionInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  id: idSchema.optional(),
  key: z.string().trim().min(1).max(80).optional(),
  title: z.string().trim().min(1).max(160),
  icon: z.string().trim().max(16).optional(),
  content: z.string().trim().max(50_000),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

export const worldSectionSchema = z.object({
  id: idSchema,
  key: z.string(),
  title: z.string(),
  icon: z.string().nullable(),
  content: z.string(),
  sortOrder: z.number().int(),
  updatedAt: z.string(),
});

export type WorldSectionInput = z.input<typeof worldSectionInputSchema>;
export type WorldSection = z.output<typeof worldSectionSchema>;
