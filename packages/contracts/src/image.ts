import { z } from "zod";
import { idSchema, referenceSchema } from "./common.js";

export const imageEntityTypeSchema = z.enum(["character", "faction", "item", "skill"]);

export const MAX_IMAGE_ALLOWED_HOSTS = 50;

/** Validate a remote image host allowlist entry (exact hostname or `*.example.com`). */
export function isValidImageAllowedHost(value: string): boolean {
  if (
    value.length === 0 ||
    value.length > 253 ||
    !/^(?:\*\.)?[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(value)
  ) {
    return false;
  }
  const hostPart = value.startsWith("*.") ? value.slice(2) : value;
  return !hostPart.includes("..");
}

export const imageAllowedHostSchema = z
  .string()
  .trim()
  .max(253, "Hostnames must be at most 253 characters.")
  .refine(
    (value) => isValidImageAllowedHost(value.toLowerCase()),
    "Use a hostname such as cdn.example.com or *.example.com.",
  );

export const imageAllowedHostsSchema = z
  .array(imageAllowedHostSchema)
  .max(MAX_IMAGE_ALLOWED_HOSTS, `Use at most ${MAX_IMAGE_ALLOWED_HOSTS} allowed image hosts.`);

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
