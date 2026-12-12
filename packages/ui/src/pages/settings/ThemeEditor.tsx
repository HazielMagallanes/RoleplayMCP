import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Check, Palette, Save } from "lucide-react";
import { themeContrastIssues, type Theme } from "@roleplay/contracts";
import { updateTheme } from "@/lib/api";
import { THEME_PRESET_ENTRIES, resolvePreset } from "@/lib/theme";

const DISPLAY_FONTS = ["cinzel", "fraunces", "spectral"] as const;
const BODY_FONTS = ["inter", "source-sans"] as const;
const TEXTURES = ["none", "noise", "parchment"] as const;
const FONT_LABELS: Record<string, string> = {
  cinzel: "Cinzel",
  fraunces: "Fraunces",
  spectral: "Spectral",
  inter: "Inter",
  "source-sans": "Source Sans 3",
};

const COLOR_FIELDS: { key: keyof Theme; labelKey: string }[] = [
  { key: "accent", labelKey: "accent" },
  { key: "background", labelKey: "background" },
  { key: "surface", labelKey: "surface" },
  { key: "elevated", labelKey: "elevated" },
  { key: "text", labelKey: "text" },
  { key: "muted", labelKey: "muted" },
  { key: "border", labelKey: "border" },
];

export function ThemeEditor({
  campaign,
  theme,
  onThemeChange,
}: {
  campaign: string;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  const savedTimer = useRef<number | undefined>(undefined);
  const setTheme = onThemeChange;

  useEffect(
    () => () => {
      if (savedTimer.current !== undefined) window.clearTimeout(savedTimer.current);
    },
    [],
  );

  const themeMutation = useMutation({
    mutationFn: () => updateTheme(campaign, theme),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["campaign", campaign] });
      setSaved(true);
      if (savedTimer.current !== undefined) window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => setSaved(false), 2500);
    },
  });

  const contrastIssues = themeContrastIssues(theme);
  const hasContrastIssue = contrastIssues.length > 0;

  return (
    <section className="card p-6">
      <h2 className="mb-5 flex items-center gap-2 font-display text-xl">
        <Palette className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
        {t("settings.theme")}
      </h2>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1.5">
          <span className="text-xs uppercase tracking-wider text-[var(--muted)]">
            {t("settings.preset")}
          </span>
          <select
            className="select"
            value={theme.preset}
            onChange={(event) => {
              const preset = event.target.value;
              setTheme(
                preset === "custom" ? { ...theme, preset: "custom" } : resolvePreset(preset),
              );
            }}
          >
            {THEME_PRESET_ENTRIES.map((preset) => (
              <option key={preset.preset} value={preset.preset}>
                {t(`settings.presets.${preset.preset}`)}
              </option>
            ))}
            <option value="custom">{t("settings.presets.custom")}</option>
          </select>
        </label>

        <label className="space-y-1.5">
          <span className="text-xs uppercase tracking-wider text-[var(--muted)]">
            {t("settings.mode")}
          </span>
          <select
            className="select"
            value={theme.mode}
            onChange={(event) => {
              const mode = event.target.value as Theme["mode"];
              if (mode !== theme.mode) {
                setTheme(resolvePreset(mode === "light" ? "parchment" : "slate"));
              }
            }}
          >
            <option value="dark">{t("settings.dark")}</option>
            <option value="light">{t("settings.light")}</option>
          </select>
        </label>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {COLOR_FIELDS.map((field) => (
          <label key={field.key} className="space-y-1.5">
            <span className="text-xs text-[var(--muted)]">{t(`settings.${field.labelKey}`)}</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={String(theme[field.key])}
                onChange={(event) =>
                  setTheme({ ...theme, [field.key]: event.target.value, preset: "custom" })
                }
                className="h-9 w-10 shrink-0 cursor-pointer rounded border border-[var(--border)] bg-transparent"
                aria-label={t(`settings.${field.labelKey}`)}
              />
              <input
                className="input font-mono text-xs"
                value={String(theme[field.key])}
                onChange={(event) =>
                  setTheme({ ...theme, [field.key]: event.target.value, preset: "custom" })
                }
                aria-label={t(`settings.${field.labelKey}`)}
              />
            </div>
          </label>
        ))}
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <label className="space-y-1.5">
          <span className="text-xs text-[var(--muted)]">{t("settings.displayFont")}</span>
          <select
            className="select"
            value={theme.displayFont}
            onChange={(event) =>
              setTheme({ ...theme, displayFont: event.target.value as Theme["displayFont"] })
            }
          >
            {DISPLAY_FONTS.map((font) => (
              <option key={font} value={font}>
                {FONT_LABELS[font] ?? font}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="text-xs text-[var(--muted)]">{t("settings.bodyFont")}</span>
          <select
            className="select"
            value={theme.bodyFont}
            onChange={(event) =>
              setTheme({ ...theme, bodyFont: event.target.value as Theme["bodyFont"] })
            }
          >
            {BODY_FONTS.map((font) => (
              <option key={font} value={font}>
                {FONT_LABELS[font] ?? font}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="text-xs text-[var(--muted)]">{t("settings.texture")}</span>
          <select
            className="select"
            value={theme.texture}
            onChange={(event) =>
              setTheme({ ...theme, texture: event.target.value as Theme["texture"] })
            }
          >
            {TEXTURES.map((texture) => (
              <option key={texture} value={texture}>
                {t(`settings.textures.${texture}`)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {hasContrastIssue && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-400/30 bg-red-500/10 p-3 text-xs text-[var(--text)]"
        >
          {t("settings.contrastWarning")}
          <span className="mt-1 block opacity-80">{contrastIssues[0]}</span>
        </p>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="btn btn-primary"
          disabled={themeMutation.isPending || hasContrastIssue}
          onClick={() => themeMutation.mutate()}
        >
          <Save className="h-4 w-4" />
          {themeMutation.isPending ? t("common.loading") : t("settings.saveTheme")}
        </button>
        {saved && (
          <span
            role="status"
            aria-live="polite"
            className="inline-flex items-center gap-1 text-xs text-[var(--text)]"
          >
            <Check className="h-3.5 w-3.5" />
            {t("settings.themeSaved")}
          </span>
        )}
        {themeMutation.isError && (
          <span className="text-xs text-[var(--text)]">
            {themeMutation.error instanceof Error ? themeMutation.error.message : t("common.error")}
          </span>
        )}
      </div>
    </section>
  );
}
