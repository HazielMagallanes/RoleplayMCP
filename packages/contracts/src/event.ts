import { z } from "zod";
import { idSchema, referenceSchema } from "./common.js";

export const eventKindSchema = z.enum(["turn", "scene", "milestone", "session"]);

/** Curated events cannot masquerade as hidden turn events; use turn_commit. */
export const curatedEventKindSchema = z.enum(["scene", "milestone", "session"]);

export const eventRecordInputSchema = z.object({
  campaign: referenceSchema.optional(),
  clientEventId: z.string().trim().min(1).max(200).optional(),
  kind: curatedEventKindSchema.default("scene"),
  title: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(4_000),
  details: z.string().trim().max(50_000).optional(),
  worldYear: z.number().int().min(-1_000_000).max(1_000_000).optional(),
  worldDateLabel: z.string().trim().max(200).optional(),
  worldTimeOfDay: z.string().trim().max(80).optional(),
  location: z.string().trim().max(200).optional(),
  importance: z.number().int().min(1).max(5).default(3),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  participants: z.array(referenceSchema).max(50).default([]),
  factions: z.array(referenceSchema).max(20).default([]),
});

export const eventUpdateInputSchema = z.object({
  campaign: referenceSchema.optional(),
  event: idSchema,
  title: z.string().trim().min(1).max(200).optional(),
  summary: z.string().trim().min(1).max(4_000).optional(),
  details: z.string().trim().max(50_000).nullable().optional(),
  worldYear: z.number().int().min(-1_000_000).max(1_000_000).nullable().optional(),
  worldDateLabel: z.string().trim().max(200).nullable().optional(),
  worldTimeOfDay: z.string().trim().max(80).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  importance: z.number().int().min(1).max(5).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
});

export const eventSchema = z.object({
  id: idSchema,
  kind: eventKindSchema,
  title: z.string(),
  summary: z.string(),
  details: z.string().nullable(),
  worldYear: z.number().int().nullable(),
  worldDateLabel: z.string().nullable(),
  worldTimeOfDay: z.string().nullable(),
  location: z.string().nullable(),
  importance: z.number().int(),
  tags: z.array(z.string()),
  participants: z.array(z.object({ id: idSchema, name: z.string(), role: z.string().nullable() })),
  factions: z.array(z.object({ id: idSchema, name: z.string() })),
  createdAt: z.string(),
});

export type EventRecordInput = z.input<typeof eventRecordInputSchema>;
export type EventUpdateInput = z.input<typeof eventUpdateInputSchema>;
export type EventKind = z.output<typeof eventKindSchema>;
export type EventRecord = z.output<typeof eventSchema>;
