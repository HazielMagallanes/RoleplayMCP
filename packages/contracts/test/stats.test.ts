import { describe, expect, it } from "vitest";
import {
  STAT_VALUE_MAX,
  STAT_VALUE_MIN,
  characterStatSchema,
  statDefinitionInputSchema,
  statsAdjustInputSchema,
  statsSetInputSchema,
  turnCommitInputSchema,
} from "../src/index.js";

const MAX_STRING = "9223372036854775807";
const MIN_STRING = "-9223372036854775808";

describe("bigint stat contracts", () => {
  it("exposes the signed 64-bit stat bounds", () => {
    expect(STAT_VALUE_MAX).toBe(9223372036854775807n);
    expect(STAT_VALUE_MIN).toBe(-9223372036854775808n);
  });

  it("normalizes definition bounds and defaults to canonical strings", () => {
    expect(
      statDefinitionInputSchema.parse({
        key: "power",
        name: "Power",
        minValue: MIN_STRING,
        maxValue: MAX_STRING,
        defaultValue: 1_000_001,
      }),
    ).toMatchObject({
      minValue: MIN_STRING,
      maxValue: MAX_STRING,
      defaultValue: "1000001",
    });
    expect(
      statDefinitionInputSchema.parse({ key: "small", name: "Small", maxValue: 20 }),
    ).toMatchObject({ maxValue: "20" });
  });

  it("normalizes stat set and adjust values while preserving null maxima", () => {
    expect(
      statsSetInputSchema.parse({
        character: "Kael",
        stats: [{ key: "power", value: "1000001", maxValue: MAX_STRING }],
      }).stats[0],
    ).toMatchObject({ value: "1000001", maxValue: MAX_STRING });
    expect(
      statsSetInputSchema.parse({
        character: "Kael",
        stats: [{ key: "power", value: 12, maxValue: null }],
      }).stats[0],
    ).toMatchObject({ value: "12", maxValue: null });
    expect(
      statsAdjustInputSchema.parse({
        character: "Kael",
        stats: [{ key: "power", delta: MIN_STRING }],
      }).stats[0],
    ).toMatchObject({ delta: MIN_STRING });
  });

  it("rejects values outside signed 64-bit integers and malformed strings", () => {
    for (const value of [
      "9223372036854775808",
      "-9223372036854775809",
      "1.5",
      "abc",
      "1e3",
      "+1",
      " 1",
      "12345678901234567890",
    ]) {
      expect(
        statsSetInputSchema.safeParse({ character: "Kael", stats: [{ key: "hp", value }] }).success,
        value,
      ).toBe(false);
    }
    for (const value of [1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(
        statsSetInputSchema.safeParse({ character: "Kael", stats: [{ key: "hp", value }] }).success,
        String(value),
      ).toBe(false);
    }
  });

  it("normalizes turn stat changes and stores canonical strings", () => {
    const parsed = turnCommitInputSchema.parse({
      summary: "Power surge.",
      changes: [
        {
          op: "stat",
          character: "Kael",
          key: "power",
          value: "9223372036854775807",
          delta: 5,
          maxValue: "9223372036854775807",
        },
      ],
    });
    expect(parsed.changes[0]).toMatchObject({
      op: "stat",
      value: "9223372036854775807",
      delta: "5",
      maxValue: "9223372036854775807",
    });
    expect(() =>
      turnCommitInputSchema.parse({
        summary: "Too large.",
        changes: [
          {
            op: "stat",
            character: "Kael",
            key: "power",
            value: "9223372036854775808",
          },
        ],
      }),
    ).toThrow();
  });

  it("requires stat outputs to be decimal strings", () => {
    expect(
      characterStatSchema.parse({
        key: "power",
        name: "Power",
        value: MAX_STRING,
        maxValue: null,
        minValue: MIN_STRING,
        category: null,
        description: null,
        sortOrder: 0,
      }),
    ).toMatchObject({ value: MAX_STRING, minValue: MIN_STRING, maxValue: null });
    expect(() =>
      characterStatSchema.parse({
        key: "power",
        name: "Power",
        value: 10,
        maxValue: null,
        minValue: 0,
        category: null,
        description: null,
        sortOrder: 0,
      }),
    ).toThrow();
    expect(() =>
      characterStatSchema.parse({
        key: "power",
        name: "Power",
        value: "9223372036854775808",
        maxValue: null,
        minValue: "0",
        category: null,
        description: null,
        sortOrder: 0,
      }),
    ).toThrow();
  });
});
