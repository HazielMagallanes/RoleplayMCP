import { z } from "zod";
import { idSchema, referenceSchema } from "./common.js";

export const imageEntityTypeSchema = z.enum(["character", "faction", "item", "skill"]);

const httpsUrlSchema = z
  .url()
  .max(4_096)
  .refine((value) => /^https:\/\//i.test(value), "Use an https URL.");
const httpUrlSchema = z
  .url()
  .max(4_096)
  .refine((value) => /^https?:\/\//i.test(value), "Use an http or https URL.");

export const imageAttachInputSchema = z
  .object({
    campaign: referenceSchema.optional(),
    entityType: imageEntityTypeSchema,
    entity: referenceSchema,
    imageUrl: httpsUrlSchema.optional(),
    pageUrl: httpsUrlSchema.optional(),
    imagePath: z.string().trim().min(1).max(4_096).optional(),
    sourceUrl: httpUrlSchema.optional(),
    credit: z.string().trim().max(500).optional(),
    query: z.string().trim().max(500).optional(),
  })
  .refine(
    (value) =>
      [value.imageUrl, value.pageUrl, value.imagePath].filter((item) => item !== undefined)
        .length === 1,
    "Provide exactly one of imageUrl, pageUrl or imagePath",
  );

export const imageRemoveInputSchema = z.object({
  campaign: referenceSchema.optional(),
  entityType: imageEntityTypeSchema,
  entity: referenceSchema,
});

export const imageInfoSchema = z.object({
  id: idSchema,
  kind: z.enum(["portrait", "emblem", "icon"]),
  origin: z.enum(["upload", "agent_search", "generated", "system"]),
  width: z.number().int(),
  height: z.number().int(),
  variants: z.record(z.string(), z.string()),
  sourceUrl: z.string().nullable(),
  sourcePage: z.string().nullable(),
  credit: z.string().nullable(),
});

export const imageAttributionSchema = z.object({
  origin: z.enum(["upload", "agent_search", "generated", "system"]),
  sourceUrl: z.string().nullable(),
  sourcePage: z.string().nullable(),
  credit: z.string().nullable(),
});

export type ImageEntityType = z.output<typeof imageEntityTypeSchema>;
export type ImageAttachInput = z.input<typeof imageAttachInputSchema>;
export type ImageRemoveInput = z.input<typeof imageRemoveInputSchema>;
export type ImageInfo = z.output<typeof imageInfoSchema>;
export type ImageAttribution = z.output<typeof imageAttributionSchema>;
