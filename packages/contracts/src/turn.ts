import { z } from "zod";
import { referenceSchema } from "./common.js";
import { MAX_INVENTORY_QUANTITY } from "./item.js";
import { MAX_STAT_VALUE } from "./stats.js";

const statChangeSchema = z
  .object({
    op: z.literal("stat"),
    character: referenceSchema,
    key: referenceSchema,
    value: z.number().int().min(-MAX_STAT_VALUE).max(MAX_STAT_VALUE).optional(),
    delta: z.number().int().min(-MAX_STAT_VALUE).max(MAX_STAT_VALUE).optional(),
    maxValue: z.number().int().min(-MAX_STAT_VALUE).max(MAX_STAT_VALUE).nullable().optional(),
    notes: z.string().trim().max(2_000).nullable().optional(),
  })
  .refine((value) => value.value !== undefined || value.delta !== undefined, {
    message: "stat change needs value or delta",
  });

const inventoryChangeSchema = z
  .object({
    op: z.literal("inventory"),
    character: referenceSchema,
    item: referenceSchema,
    quantity: z.number().int().min(0).max(MAX_INVENTORY_QUANTITY).optional(),
    quantityDelta: z
      .number()
      .int()
      .min(-MAX_INVENTORY_QUANTITY)
      .max(MAX_INVENTORY_QUANTITY)
      .optional(),
    equipped: z.boolean().optional(),
    notes: z.string().trim().max(2_000).nullable().optional(),
  })
  .refine((value) => value.quantity !== undefined || value.quantityDelta !== undefined, {
    message: "inventory change needs quantity or quantityDelta",
  });

const skillChangeSchema = z
  .object({
    op: z.literal("skill"),
    character: referenceSchema,
    skill: referenceSchema,
    mastery: z.number().int().min(0).max(100).optional(),
    delta: z.number().int().min(-100).max(100).optional(),
    rank: z.string().trim().max(80).nullable().optional(),
    notes: z.string().trim().max(2_000).nullable().optional(),
  })
  .refine((value) => value.mastery !== undefined || value.delta !== undefined, {
    message: "skill change needs mastery or delta",
  });

const relationshipChangeSchema = z
  .object({
    op: z.literal("relationship"),
    from: referenceSchema,
    to: referenceSchema,
    kind: referenceSchema.max(80).optional(),
    affinity: z.number().int().min(-100).max(100).optional(),
    affinityDelta: z.number().int().min(-200).max(200).optional(),
    trust: z.number().int().min(0).max(100).optional(),
    trustDelta: z.number().int().min(-100).max(100).optional(),
    notes: z.string().trim().max(10_000).nullable().optional(),
  })
  .refine(
    (value) =>
      value.kind !== undefined ||
      value.affinity !== undefined ||
      value.affinityDelta !== undefined ||
      value.trust !== undefined ||
      value.trustDelta !== undefined ||
      value.notes !== undefined,
    { message: "relationship change is empty" },
  );

const factionReputationChangeSchema = z
  .object({
    op: z.literal("factionReputation"),
    faction: referenceSchema,
    character: referenceSchema,
    standing: z.number().int().min(-100).max(100).optional(),
    standingDelta: z.number().int().min(-200).max(200).optional(),
    title: z.string().trim().max(120).nullable().optional(),
    notes: z.string().trim().max(5_000).nullable().optional(),
  })
  .refine(
    (value) =>
      value.standing !== undefined ||
      value.standingDelta !== undefined ||
      value.title !== undefined ||
      value.notes !== undefined,
    { message: "faction reputation change is empty" },
  );

const factionChangeSchema = z
  .object({
    op: z.literal("faction"),
    faction: referenceSchema,
    influence: z.number().int().min(0).max(100).optional(),
    influenceDelta: z.number().int().min(-100).max(100).optional(),
    status: z.string().trim().max(40).optional(),
    currentAgenda: z.string().trim().max(5_000).optional(),
  })
  .refine(
    (value) =>
      value.influence !== undefined ||
      value.influenceDelta !== undefined ||
      value.status !== undefined ||
      value.currentAgenda !== undefined,
    { message: "faction change is empty" },
  );

const characterStatusChangeSchema = z
  .object({
    op: z.literal("characterStatus"),
    character: referenceSchema,
    status: z.string().trim().min(1).max(40).optional(),
    summary: z.string().trim().max(500).nullable().optional(),
  })
  .refine((value) => value.status !== undefined || value.summary !== undefined, {
    message: "character status change is empty",
  });

const worldSectionChangeSchema = z.object({
  op: z.literal("worldSection"),
  key: referenceSchema.max(80).optional(),
  title: referenceSchema.max(160),
  icon: z.string().trim().max(16).optional(),
  content: z.string().trim().max(50_000),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

const timeChangeSchema = z
  .object({
    op: z.literal("time"),
    worldYear: z.number().int().min(-1_000_000).max(1_000_000).optional(),
    worldDateLabel: z.string().trim().max(200).optional(),
    worldTimeOfDay: z.string().trim().max(80).optional(),
  })
  .refine(
    (value) =>
      value.worldYear !== undefined ||
      value.worldDateLabel !== undefined ||
      value.worldTimeOfDay !== undefined,
    { message: "time change is empty" },
  );

export const turnChangeSchema = z.discriminatedUnion("op", [
  statChangeSchema,
  inventoryChangeSchema,
  skillChangeSchema,
  relationshipChangeSchema,
  factionReputationChangeSchema,
  factionChangeSchema,
  characterStatusChangeSchema,
  worldSectionChangeSchema,
  timeChangeSchema,
]);

export const turnCommitInputSchema = z.object({
  campaign: referenceSchema.optional(),
  clientTurnId: referenceSchema.max(200).optional(),
  summary: referenceSchema.max(4_000),
  details: z.string().trim().max(50_000).optional(),
  kind: z.literal("turn").default("turn"),
  title: referenceSchema.max(200).optional(),
  worldYear: z.number().int().min(-1_000_000).max(1_000_000).optional(),
  worldDateLabel: z.string().trim().max(200).optional(),
  worldTimeOfDay: z.string().trim().max(80).optional(),
  location: z.string().trim().max(200).optional(),
  importance: z.number().int().min(1).max(5).default(1),
  tags: z.array(referenceSchema.max(60)).max(30).default([]),
  participants: z.array(referenceSchema).max(50).default([]),
  factions: z.array(referenceSchema).max(20).default([]),
  changes: z.array(turnChangeSchema).max(200).default([]),
});

export type TurnChange = z.output<typeof turnChangeSchema>;
export type TurnCommitInput = z.input<typeof turnCommitInputSchema>;

export interface TurnCommitResult {
  eventId: string;
  summary: string;
  applied: number;
  updatedAt: string;
  deduplicated?: boolean;
}
