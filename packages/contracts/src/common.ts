import { z } from "zod";

export const idSchema = z.uuid();
export const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens");

export const nameSchema = z.string().trim().min(1).max(200);
export const referenceSchema = z.string().trim().min(1).max(200);
export const textSchema = z.string().trim().max(50_000).nullable().optional();

/** Maximum length accepted by free-text list filters. */
export const MAX_SEARCH_QUERY_LENGTH = 200;

export function slugify(value: string): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return slug.replace(/-$/, "");
}
