import { describe, expect, it } from "vitest";
import { bestForeground, contrastRatio, relativeLuminance, slugify } from "../src/index.js";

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

const random = seededRandom(0x51a6c0de);
const integer = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
const pick = <T>(values: readonly T[]): T => values[integer(0, values.length - 1)]!;
const hex = () => `#${Array.from({ length: 6 }, () => pick(HEX)).join("")}`;

const HEX = [..."0123456789abcdef"] as const;
const ALPHABET = "aZ09 -_éñ☃/%\\\n\t'\"\u0301";

describe("contract properties", () => {
  it("slugify always returns an idempotent, bounded, lowercase slug", () => {
    for (let index = 0; index < 300; index += 1) {
      const length = integer(0, 140);
      const input = Array.from({ length }, () => pick([...ALPHABET])).join("");
      const slug = slugify(input);
      expect(slug.length).toBeLessThanOrEqual(80);
      expect(slug).toBe(slug.toLowerCase());
      expect(slug).toMatch(/^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/);
      expect(slugify(slug)).toBe(slug);
    }
  });

  it("contrast ratio is symmetric, bounded and chooses an accessible foreground", () => {
    for (let index = 0; index < 200; index += 1) {
      const foreground = hex();
      const background = hex();
      const luminance = relativeLuminance(foreground);
      expect(luminance).toBeGreaterThanOrEqual(0);
      expect(luminance).toBeLessThanOrEqual(1);
      const ratio = contrastRatio(foreground, background);
      expect(ratio).toBeGreaterThanOrEqual(1);
      expect(ratio).toBeLessThanOrEqual(21);
      expect(ratio).toBeCloseTo(contrastRatio(background, foreground), 10);

      const chosen = bestForeground(background);
      const alternative = chosen === "#ffffff" ? "#0b0b0c" : "#ffffff";
      const chosenRatio = contrastRatio(chosen, background);
      const alternativeRatio = contrastRatio(alternative, background);
      expect(chosenRatio).toBeGreaterThanOrEqual(alternativeRatio);
      expect(Math.max(chosenRatio, alternativeRatio)).toBeGreaterThan(4.4);
    }
  });

  it("rejects malformed hex colors instead of producing NaN contrast", () => {
    for (const invalid of ["", "#fff", "#12345g", "#1234567", "rgb(0,0,0)"]) {
      expect(() => relativeLuminance(invalid)).toThrow(/Invalid hex color/);
      expect(() => contrastRatio(invalid, "#ffffff")).toThrow(/Invalid hex color/);
    }
  });
});
