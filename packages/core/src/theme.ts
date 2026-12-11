import {
  DEFAULT_THEME,
  paletteSchema,
  themeContrastIssues,
  themeForPreset,
  type Theme,
  type ThemeInput,
} from "@roleplay/contracts";
import { badRequest } from "./errors.js";

export function validateTheme(theme: Theme): void {
  const issues = themeContrastIssues(theme);
  if (issues[0]) throw badRequest(issues[0]);
}

export function buildTheme(input: ThemeInput | undefined, base: Theme = DEFAULT_THEME): Theme {
  if (!input) return { ...base };
  if (input.preset && input.preset !== "custom") {
    const preset = themeForPreset(input.preset);
    const theme = paletteSchema.parse({ ...preset, ...input, preset: input.preset });
    validateTheme(theme);
    return theme;
  }
  // Custom palettes are partial updates: keep the campaign's current colors
  // for every field the caller did not explicitly override.
  const theme = paletteSchema.parse({ ...base, ...input, preset: "custom" });
  validateTheme(theme);
  return theme;
}
