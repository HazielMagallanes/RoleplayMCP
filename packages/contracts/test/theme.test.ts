import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME,
  THEME_PRESETS,
  bestForeground,
  contrastRatio,
  paletteSchema,
  themeContrastIssues,
  themeForPreset,
  type Theme,
} from "../src/index.js";

function assertReadable(theme: Theme): void {
  expect(themeContrastIssues(theme)).toEqual([]);
  expect(contrastRatio(bestForeground(theme.accent), theme.accent)).toBeGreaterThanOrEqual(4.5);
}

describe("theme presets", () => {
  it("uses slate as the default", () => {
    expect(DEFAULT_THEME.preset).toBe("slate");
    expect(themeForPreset("slate")).toEqual(DEFAULT_THEME);
    expect(paletteSchema.parse({}).preset).toBe("slate");
    expect(DEFAULT_THEME.texture).toBe("none");
    expect(DEFAULT_THEME.displayFont).toBe("fraunces");
  });

  it("keeps every preset schema-valid and readable", () => {
    for (const theme of Object.values(THEME_PRESETS)) {
      expect(paletteSchema.parse(theme)).toEqual(theme);
      assertReadable(theme);
    }
  });

  it("rejects low-contrast muted and accent colors", () => {
    const lowMuted = { ...DEFAULT_THEME, muted: "#33373d" };
    expect(themeContrastIssues(lowMuted).some((issue) => issue.startsWith("muted/"))).toBe(true);

    const lowAccent = { ...DEFAULT_THEME, accent: "#3a6ea5" };
    expect(themeContrastIssues(lowAccent).some((issue) => issue.startsWith("accent/"))).toBe(true);

    const lowText = { ...DEFAULT_THEME, text: "#6b7280" };
    expect(themeContrastIssues(lowText).some((issue) => issue.startsWith("text/"))).toBe(true);

    expect(themeContrastIssues({ ...DEFAULT_THEME, accent: "#f5c56b" })).toEqual([]);
  });

  it("rejects malformed colors instead of comparing NaN", () => {
    expect(themeContrastIssues({ ...DEFAULT_THEME, text: "#123" })).toContain(
      "text must be a #rrggbb color.",
    );
    expect(() => contrastRatio("#123", "#000000")).toThrow(/Invalid hex color/);
    expect(bestForeground("not-a-color")).toBe("#0b0b0c");
  });
});
