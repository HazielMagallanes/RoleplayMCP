import type { CSSProperties } from "react";
import { DEFAULT_THEME, THEME_PRESETS, bestForeground, type Theme } from "@roleplay/contracts";

const DISPLAY_FONTS: Record<string, string> = {
  cinzel: '"Cinzel", Georgia, serif',
  fraunces: '"Fraunces", Georgia, serif',
  spectral: '"Spectral", Georgia, serif',
};

const BODY_FONTS: Record<string, string> = {
  inter: '"Inter", system-ui, sans-serif',
  "source-sans": '"Source Sans 3", system-ui, sans-serif',
};

export const THEME_PRESET_ENTRIES = Object.values(THEME_PRESETS);

export function themeStyle(theme: Theme): CSSProperties {
  return {
    "--bg": theme.background,
    "--surface": theme.surface,
    "--elevated": theme.elevated,
    "--text": theme.text,
    "--muted": theme.muted,
    "--accent": theme.accent,
    "--accent-contrast": bestForeground(theme.accent),
    "--border": theme.border,
    "--font-display": DISPLAY_FONTS[theme.displayFont] ?? DISPLAY_FONTS.cinzel,
    "--font-body": BODY_FONTS[theme.bodyFont] ?? BODY_FONTS.inter,
    "--texture-opacity":
      theme.texture === "none" ? "0" : theme.texture === "parchment" ? "0.06" : "0.035",
    colorScheme: theme.mode,
  } as CSSProperties;
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  const style = themeStyle(theme);
  for (const [key, value] of Object.entries(style)) {
    if (key.startsWith("--")) root.style.setProperty(key, String(value));
  }
  root.style.colorScheme = theme.mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.background);
}

export function resolvePreset(preset: string): Theme {
  return { ...(THEME_PRESETS[preset as keyof typeof THEME_PRESETS] ?? DEFAULT_THEME) };
}
