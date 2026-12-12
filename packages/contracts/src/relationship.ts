import { z } from "zod";
import { idSchema } from "./common.js";

export const relationshipSetInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  from: z.string().trim().min(1),
  to: z.string().trim().min(1),
  kind: z.string().trim().min(1).max(80).optional(),
  affinity: z.number().int().min(-100).max(100).optional(),
  trust: z.number().int().min(0).max(100).optional(),
  notes: z.string().trim().max(10_000).nullable().optional(),
});

export const relationshipSchema = z.object({
  id: idSchema,
  fromCharacterId: idSchema,
  fromName: z.string(),
  toCharacterId: idSchema,
  toName: z.string(),
  kind: z.string(),
  affinity: z.number().int(),
  trust: z.number().int(),
  notes: z.string().nullable(),
  updatedAt: z.string(),
});

export type RelationshipSetInput = z.input<typeof relationshipSetInputSchema>;
export type Relationship = z.output<typeof relationshipSchema>;
