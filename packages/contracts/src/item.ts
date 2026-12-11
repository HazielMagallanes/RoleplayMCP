import { z } from "zod";
import { idSchema } from "./common.js";

export const MAX_INVENTORY_QUANTITY = 1_000_000;

export const itemCreateInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(10_000).optional(),
  type: z.string().trim().max(80).optional(),
  rarity: z.string().trim().max(40).default("common"),
  icon: z.string().trim().max(16).default("◈"),
  modifiers: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
  lore: z.string().trim().max(20_000).optional(),
});

export const itemUpdateInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  item: z.string().trim().min(1),
  name: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(10_000).nullable().optional(),
  type: z.string().trim().max(80).nullable().optional(),
  rarity: z.string().trim().max(40).optional(),
  icon: z.string().trim().max(16).optional(),
  modifiers: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  lore: z.string().trim().max(20_000).nullable().optional(),
});

export const inventoryAddInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  character: z.string().trim().min(1),
  item: z.string().trim().min(1),
  quantity: z.number().int().min(1).max(MAX_INVENTORY_QUANTITY).default(1),
  equipped: z.boolean().optional(),
  notes: z.string().trim().max(2_000).optional(),
});

export const inventoryRemoveInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  character: z.string().trim().min(1),
  item: z.string().trim().min(1),
  quantity: z.number().int().min(1).max(MAX_INVENTORY_QUANTITY).optional(),
});

export const inventoryEntrySchema = z.object({
  itemId: idSchema,
  name: z.string(),
  icon: z.string(),
  type: z.string().nullable(),
  rarity: z.string(),
  quantity: z.number().int(),
  equipped: z.boolean(),
  notes: z.string().nullable(),
  imageUrl: z.string().nullable(),
});

export type ItemCreateInput = z.input<typeof itemCreateInputSchema>;
export type ItemUpdateInput = z.input<typeof itemUpdateInputSchema>;
export type InventoryAddInput = z.input<typeof inventoryAddInputSchema>;
export type InventoryRemoveInput = z.input<typeof inventoryRemoveInputSchema>;
export type InventoryEntry = z.output<typeof inventoryEntrySchema>;
