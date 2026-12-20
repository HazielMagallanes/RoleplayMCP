import { describe, expect, it } from "vitest";
import {
  clamp,
  containsPattern,
  decodeKeysetCursor,
  decodeTimestampCursor,
  deriveTitleFromSummary,
  encodeKeysetCursor,
  encodeTimestampCursor,
  masteryRank,
  previewText,
} from "../src/index.js";

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const random = seededRandom(0xc0ffee);
const integer = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
const uuid = () =>
  [
    Array.from({ length: 8 }, () => pick(HEX)).join(""),
    "4000",
    "8000",
    `${pick([..."89ab"] as const)}000`,
    Array.from({ length: 12 }, () => pick(HEX)).join(""),
  ].join("-");
function pick<T>(values: readonly T[]): T {
  return values[integer(0, values.length - 1)]!;
}

const HEX = [..."0123456789abcdef"] as const;
const ALPHABET = "abcXYZ 019-_%\\/:|\n\téñ…";

describe("core utility properties", () => {
  it("cursor encoders round-trip random timestamps and references", () => {
    for (let index = 0; index < 200; index += 1) {
      const id = uuid();
      const createdAt = new Date(1_600_000_000_000 + integer(0, 500_000_000_000));
      const timestampCursor = encodeTimestampCursor({ createdAt, id });
      expect(decodeTimestampCursor(timestampCursor)).toEqual({ createdAt, id });

      const name = Array.from({ length: integer(0, 80) }, () => pick([..."abcXYZ 019-é"])).join("");
      const keysetCursor = encodeKeysetCursor({ name, id });
      expect(decodeKeysetCursor(keysetCursor)).toEqual({ name, id });
    }
  });

  it("cursor decoders return null for arbitrary malformed text", () => {
    for (let index = 0; index < 200; index += 1) {
      const length = integer(0, 80);
      const malformed = Array.from({ length }, () => pick([...ALPHABET])).join("");
      expect(decodeTimestampCursor(malformed)).toBeNull();
      expect(decodeKeysetCursor(malformed)).toBeNull();
    }
    expect(decodeKeysetCursor("x".repeat(513))).toBeNull();
    expect(decodeTimestampCursor("x".repeat(513))).toBeNull();
  });

  it("previewText, clamp and derived titles preserve bounds for arbitrary inputs", () => {
    for (let index = 0; index < 200; index += 1) {
      const text = pick([
        "",
        "a",
        "short",
        Array.from({ length: integer(0, 300) }, () => pick([...ALPHABET])).join(""),
      ]);
      const maxChars = integer(1, 160);
      const preview = previewText(text, maxChars);
      expect(preview).not.toBeNull();
      if (text.length > maxChars) {
        expect(preview!.length).toBeLessThanOrEqual(maxChars);
        expect(preview!.endsWith("…")).toBe(true);
      } else {
        expect(preview).toBe(text);
      }

      const value = integer(-10_000, 10_000);
      const low = integer(-10_000, 10_000);
      const high = low + integer(0, 5_000);
      const clamped = clamp(value, low, high);
      expect(clamped).toBeGreaterThanOrEqual(low);
      expect(clamped).toBeLessThanOrEqual(high);

      const summary = pick(["", "One line", "Line one\nLine two", "x".repeat(integer(0, 200))]);
      const title = deriveTitleFromSummary(summary);
      expect(title.length).toBeGreaterThan(0);
      expect(title.length).toBeLessThanOrEqual(120);
      expect(title).not.toContain("\n");
    }
  });

  it("escapes LIKE wildcards and maps mastery boundaries consistently", () => {
    for (let index = 0; index < 100; index += 1) {
      const raw = Array.from({ length: integer(1, 40) }, () => pick([...ALPHABET])).join("");
      const pattern = containsPattern(raw);
      expect(pattern.startsWith("%")).toBe(true);
      expect(pattern.endsWith("%")).toBe(true);
      const inner = pattern.slice(1, -1);
      expect(inner.replace(/\\([\\%_])/g, "")).not.toMatch(/[\\%_]/);
    }
    expect(masteryRank(-1)).toBe("Untrained");
    expect(masteryRank(0)).toBe("Untrained");
    expect(masteryRank(1)).toBe("Novice");
    expect(masteryRank(25)).toBe("Novice");
    expect(masteryRank(26)).toBe("Apprentice");
    expect(masteryRank(50)).toBe("Apprentice");
    expect(masteryRank(51)).toBe("Adept");
    expect(masteryRank(75)).toBe("Adept");
    expect(masteryRank(76)).toBe("Expert");
    expect(masteryRank(90)).toBe("Expert");
    expect(masteryRank(91)).toBe("Master");
    expect(masteryRank(100)).toBe("Master");
  });
});
