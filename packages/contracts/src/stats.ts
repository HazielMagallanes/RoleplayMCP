import { z } from "zod";

export const STAT_VALUE_MIN = -9223372036854775808n;
export const STAT_VALUE_MAX = 9223372036854775807n;

const STAT_INTEGER_PATTERN = /^-?\d{1,19}$/;

export const statIntegerInputSchema = z
  .union([
    z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
    z.string().regex(STAT_INTEGER_PATTERN, "Use a signed 64-bit integer or decimal string"),
  ])
  .transform((value, ctx) => {
    const parsed = BigInt(value);
    if (parsed < STAT_VALUE_MIN || parsed > STAT_VALUE_MAX) {
      ctx.addIssue({
        code: "custom",
        message: `Stat values must be between ${STAT_VALUE_MIN} and ${STAT_VALUE_MAX}.`,
      });
      return z.NEVER;
    }
    return parsed.toString();
  });

export const statIntegerOutputSchema = z
  .string()
  .regex(/^-?(?:0|[1-9]\d{0,18})$/, "Use a canonical signed 64-bit integer string")
  .refine((value) => {
    const parsed = BigInt(value);
    return parsed >= STAT_VALUE_MIN && parsed <= STAT_VALUE_MAX;
  }, "Stat values must fit in a signed 64-bit integer");

export const statDefinitionInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  key: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[a-z][a-z0-9_]*$/, "Use lowercase letters, numbers and underscores"),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(2_000).optional(),
  category: z.string().trim().max(60).optional(),
  minValue: statIntegerInputSchema.optional(),
  maxValue: statIntegerInputSchema.optional(),
  defaultValue: statIntegerInputSchema.optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});

const statTargetFields = {
  key: z.string().trim().min(1).max(40),
  maxValue: statIntegerInputSchema.nullable().optional(),
  notes: z.string().trim().max(2_000).nullable().optional(),
};

export const statValueSetInputSchema = z.object({
  ...statTargetFields,
  value: statIntegerInputSchema,
});

export const statValueAdjustInputSchema = z.object({
  ...statTargetFields,
  delta: statIntegerInputSchema,
});

export const statsSetInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  character: z.string().trim().min(1).max(200),
  stats: z.array(statValueSetInputSchema).min(1).max(50),
});

export const statsAdjustInputSchema = z.object({
  campaign: z.string().trim().min(1).optional(),
  character: z.string().trim().min(1).max(200),
  stats: z.array(statValueAdjustInputSchema).min(1).max(50),
});

export const characterStatSchema = z.object({
  key: z.string(),
  name: z.string(),
  value: statIntegerOutputSchema,
  maxValue: statIntegerOutputSchema.nullable(),
  minValue: statIntegerOutputSchema,
  category: z.string().nullable(),
  description: z.string().nullable(),
  sortOrder: z.number().int(),
});

export type StatDefinitionInput = z.input<typeof statDefinitionInputSchema>;
export type StatDefinition = z.output<typeof statDefinitionInputSchema>;
export type StatsSetInput = z.input<typeof statsSetInputSchema>;
export type StatsAdjustInput = z.input<typeof statsAdjustInputSchema>;
export type CharacterStat = z.output<typeof characterStatSchema>;
