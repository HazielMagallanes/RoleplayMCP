import { z } from "zod";

export const themePresetSchema = z.enum([
  "slate",
  "arcane",
  "ember",
  "verdant",
  "astral",
  "frost",
  "sanguine",
  "parchment",
  "custom",
]);

export const themeModeSchema = z.enum(["dark", "light"]);
export const displayFontSchema = z.enum(["cinzel", "fraunces", "spectral"]);
export const bodyFontSchema = z.enum(["inter", "source-sans"]);
export const textureSchema = z.enum(["none", "noise", "parchment"]);

export const paletteSchema = z.object({
  preset: themePresetSchema.default("slate"),
  mode: themeModeSchema.default("dark"),
  accent: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#8fa3b8"),
  background: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#0f1115"),
  surface: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#171a1f"),
  elevated: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#1e2228"),
  text: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#e6e8ea"),
  muted: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#9aa1a9"),
  border: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#2a2e35"),
  displayFont: displayFontSchema.default("fraunces"),
  bodyFont: bodyFontSchema.default("inter"),
  texture: textureSchema.default("none"),
});

export type Theme = z.output<typeof paletteSchema>;
export type ThemeInput = z.input<typeof paletteSchema>;

export const THEME_PRESETS = {
  slate: {
    preset: "slate",
    mode: "dark",
    accent: "#8fa3b8",
    background: "#0f1115",
    surface: "#171a1f",
    elevated: "#1e2228",
    text: "#e6e8ea",
    muted: "#9aa1a9",
    border: "#2a2e35",
    displayFont: "fraunces",
    bodyFont: "inter",
    texture: "none",
  },
  arcane: {
    preset: "arcane",
    mode: "dark",
    accent: "#c9a45c",
    background: "#0a0a0f",
    surface: "#14141c",
    elevated: "#1c1c26",
    text: "#ece6d9",
    muted: "#a9a08f",
    border: "#2a2a36",
    displayFont: "cinzel",
    bodyFont: "inter",
    texture: "noise",
  },
  ember: {
    preset: "ember",
    mode: "dark",
    accent: "#e07a4f",
    background: "#100b0a",
    surface: "#1c1310",
    elevated: "#281a15",
    text: "#f3e6da",
    muted: "#b9a08e",
    border: "#38241c",
    displayFont: "cinzel",
    bodyFont: "inter",
    texture: "noise",
  },
  verdant: {
    preset: "verdant",
    mode: "dark",
    accent: "#8fbc7a",
    background: "#080d0a",
    surface: "#111a14",
    elevated: "#18251c",
    text: "#e8f0e3",
    muted: "#a0b39a",
    border: "#26372b",
    displayFont: "fraunces",
    bodyFont: "inter",
    texture: "noise",
  },
  astral: {
    preset: "astral",
    mode: "dark",
    accent: "#8aa8ff",
    background: "#070912",
    surface: "#0f1424",
    elevated: "#161d33",
    text: "#e6e9f5",
    muted: "#9aa4c2",
    border: "#252e4a",
    displayFont: "spectral",
    bodyFont: "inter",
    texture: "noise",
  },
  frost: {
    preset: "frost",
    mode: "dark",
    accent: "#8fd4e6",
    background: "#071014",
    surface: "#0e1b21",
    elevated: "#15272f",
    text: "#e3f2f5",
    muted: "#9bb7bf",
    border: "#20373f",
    displayFont: "fraunces",
    bodyFont: "inter",
    texture: "noise",
  },
  sanguine: {
    preset: "sanguine",
    mode: "dark",
    accent: "#d76b78",
    background: "#0f080b",
    surface: "#1a0f14",
    elevated: "#27161d",
    text: "#f2e4e7",
    muted: "#bd9ca3",
    border: "#3a2028",
    displayFont: "cinzel",
    bodyFont: "inter",
    texture: "noise",
  },
  parchment: {
    preset: "parchment",
    mode: "light",
    accent: "#6b3f16",
    background: "#f5efe3",
    surface: "#fffaf1",
    elevated: "#ebe1d1",
    text: "#201a14",
    muted: "#5f5548",
    border: "#cbbda7",
    displayFont: "fraunces",
    bodyFont: "inter",
    texture: "parchment",
  },
} as const satisfies Record<string, Theme>;

export function themeForPreset(preset: keyof typeof THEME_PRESETS): Theme {
  return { ...THEME_PRESETS[preset] };
}

export const DEFAULT_THEME: Theme = themeForPreset("slate");

/**
 * WCAG relative luminance for a six-digit hex color. Invalid values throw so
 * callers can surface an actionable validation error instead of silently
 * comparing NaN.
 */
export function relativeLuminance(hex: string): number {
  const value = hex.replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(value)) {
    throw new Error(`Invalid hex color "${hex}"; use #rrggbb.`);
  }
  const channels = [0, 2, 4].map((offset) => {
    const channel = Number.parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

export function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Pick the text color with the best contrast against an accent surface. One of
 * dark/light always wins, so primary buttons remain readable for custom themes.
 */
export function bestForeground(background: string): "#0b0b0c" | "#ffffff" {
  if (!/^#[0-9a-fA-F]{6}$/.test(background)) return "#0b0b0c";
  return contrastRatio("#0b0b0c", background) >= contrastRatio("#ffffff", background)
    ? "#0b0b0c"
    : "#ffffff";
}

/**
 * The same contrast contract used by the API, the MCP tool and the Settings
 * editor. Returns human-readable issues instead of throwing so the UI can show
 * a warning and the server can turn the first issue into a 400 response.
 */
export function themeContrastIssues(theme: Theme): string[] {
  const colorFields = [
    "accent",
    "background",
    "surface",
    "elevated",
    "text",
    "muted",
    "border",
  ] as const;
  const issues: string[] = [];
  for (const field of colorFields) {
    if (!/^#[0-9a-fA-F]{6}$/.test(theme[field])) {
      issues.push(`${field} must be a #rrggbb color.`);
    }
  }
  if (issues.length > 0) return issues;

  const surfaces = ["background", "surface", "elevated"] as const;
  for (const surface of surfaces) {
    const textContrast = contrastRatio(theme.text, theme[surface]);
    if (textContrast < 4.5) {
      issues.push(
        `text/${surface} contrast is ${textContrast.toFixed(2)}:1; at least 4.5:1 is required.`,
      );
    }
    const mutedContrast = contrastRatio(theme.muted, theme[surface]);
    if (mutedContrast < 4.5) {
      issues.push(
        `muted/${surface} contrast is ${mutedContrast.toFixed(2)}:1; at least 4.5:1 is required.`,
      );
    }
    const accentContrast = contrastRatio(theme.accent, theme[surface]);
    if (accentContrast < 4.5) {
      issues.push(
        `accent/${surface} contrast is ${accentContrast.toFixed(2)}:1; at least 4.5:1 is required for small accent text.`,
      );
    }
  }
  return issues;
}
