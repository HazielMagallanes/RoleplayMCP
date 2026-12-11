import { z } from "zod";
import { idSchema } from "./common.js";

export const factionCreateInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(20_000).optional(),
  ideology: z.string().trim().max(5_000).optional(),
  goals: z.string().trim().max(10_000).optional(),
  currentAgenda: z.string().trim().max(5_000).optional(),
  resources: z.string().trim().max(5_000).optional(),
  headquarters: z.string().trim().max(200).optional(),
  status: z.string().trim().max(40).default("active"),
  influence: z.number().int().min(0).max(100).default(50),
  icon: z.string().trim().max(16).default("⚑"),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  importance: z.number().int().min(1).max(5).default(3),
});

export const factionUpdateInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  faction: z.string().trim().min(1),
  name: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(20_000).nullable().optional(),
  ideology: z.string().trim().max(5_000).nullable().optional(),
  goals: z.string().trim().max(10_000).nullable().optional(),
  currentAgenda: z.string().trim().max(5_000).nullable().optional(),
  resources: z.string().trim().max(5_000).nullable().optional(),
  headquarters: z.string().trim().max(200).nullable().optional(),
  status: z.string().trim().max(40).optional(),
  influence: z.number().int().min(0).max(100).optional(),
  icon: z.string().trim().max(16).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  importance: z.number().int().min(1).max(5).optional(),
});

export const factionMemberSetInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  faction: z.string().trim().min(1),
  character: z.string().trim().min(1),
  rank: z.string().trim().max(120).nullable().optional(),
  status: z.enum(["active", "former"]).optional(),
  notes: z.string().trim().max(2_000).nullable().optional(),
});

export const factionRelationSetInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  from: z.string().trim().min(1),
  to: z.string().trim().min(1),
  kind: z.string().trim().min(1).max(80).optional(),
  affinity: z.number().int().min(-100).max(100).optional(),
  notes: z.string().trim().max(5_000).nullable().optional(),
});

export const factionReputationSetInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  faction: z.string().trim().min(1),
  character: z.string().trim().min(1),
  standing: z.number().int().min(-100).max(100).optional(),
  title: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(5_000).nullable().optional(),
});

export type FactionCreateInput = z.input<typeof factionCreateInputSchema>;
export type FactionUpdateInput = z.input<typeof factionUpdateInputSchema>;
export type FactionMemberSetInput = z.input<typeof factionMemberSetInputSchema>;
export type FactionRelationSetInput = z.input<typeof factionRelationSetInputSchema>;
export type FactionReputationSetInput = z.input<typeof factionReputationSetInputSchema>;

export const factionSummarySchema = z.object({
  id: idSchema,
  name: z.string(),
  status: z.string(),
  influence: z.number().int(),
  icon: z.string(),
  summary: z.string().nullable(),
  imageUrl: z.string().nullable(),
  standing: z.number().int().nullable(),
  memberCount: z.number().int(),
  updatedAt: z.string(),
});

export type FactionSummary = z.output<typeof factionSummarySchema>;
