import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Check,
  Clipboard,
  Image as ImageIcon,
  KeyRound,
  Languages,
  Palette,
  Save,
} from "lucide-react";
import { themeContrastIssues, type Theme } from "@roleplay/contracts";
import { useCampaign } from "@/components/CampaignLayout";
import { LanguageMenu } from "@/components/LanguageMenu";
import { PageHeader } from "@/components/PageHeader";
import { clearSession, createSession, updateSettings, updateTheme } from "@/lib/api";
import { THEME_PRESET_ENTRIES, resolvePreset, themeStyle } from "@/lib/theme";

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

export function SettingsPage() {
  const { campaign: slug, detail } = useCampaign();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [theme, setTheme] = useState<Theme>(detail.theme);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [token, setToken] = useState("");
  const [tokenSaved, setTokenSaved] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);

  const themeMutation = useMutation({
    mutationFn: () => updateTheme(slug, theme),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["campaign", slug] });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    },
  });

  const settingsMutation = useMutation({
    mutationFn: (enabled: boolean) => updateSettings(slug, { autoImagesEnabled: enabled }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["campaign", slug] });
    },
  });

  const contrastIssues = themeContrastIssues(theme);
  const hasContrastIssue = contrastIssues.length > 0;
  const mcpSnippet = `{
  "mcp": {
    "servers": {
      "roleplay": {
        "type": "local",
        "command": ["node", "/absolute/path/to/RoleplayMCP/packages/mcp/dist/index.js"],
        "environment": {
          "DATABASE_URL": "postgresql://roleplay:roleplay@127.0.0.1:55432/roleplay"
        }
      }
    }
  }
}`;
  const httpUrl = `${window.location.origin}/mcp`;

  const saveToken = async () => {
    setTokenError(null);
    setTokenBusy(true);
    try {
      if (token.trim()) {
        await createSession(token.trim());
        setToken("");
      } else {
        await clearSession();
        window.location.reload();
        return;
      }
      setTokenSaved(true);
      window.setTimeout(() => setTokenSaved(false), 1800);
    } catch (error) {
      setTokenError(error instanceof Error ? error.message : t("auth.error"));
    } finally {
      setTokenBusy(false);
    }
  };

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(mcpSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow={t("app.subtitle")}
        title={t("settings.title")}
        subtitle={t("settings.subtitle")}
      />

      <div className="grid gap-6 xl:grid-cols-[1.2fr_0.8fr]">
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
                <span className="text-xs text-[var(--muted)]">
                  {t(`settings.${field.labelKey}`)}
                </span>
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
                {themeMutation.error instanceof Error
                  ? themeMutation.error.message
                  : t("common.error")}
              </span>
            )}
          </div>
        </section>

        <aside aria-label={t("settings.details")} className="space-y-6">
          <section className="card p-6" style={themeStyle(theme)}>
            <h2 className="mb-4 font-display text-lg">{t("settings.preview")}</h2>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <p className="text-[0.65rem] uppercase tracking-[0.2em] text-[var(--accent)]">
                {t(`settings.presets.${theme.preset}`)}
              </p>
              <h3 className="mt-1 font-display text-2xl text-[var(--text)]">{detail.name}</h3>
              <p className="mt-2 text-sm text-[var(--muted)]">
                {detail.premise ?? t("app.description")}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <span className="badge badge-accent">{t("settings.previewWorldDate")}</span>
                <span className="badge">{t("settings.previewMood")}</span>
              </div>
              <span className="btn btn-primary mt-4">{t("settings.previewAction")}</span>
            </div>
          </section>

          <section className="panel p-5">
            <h2 className="mb-3 flex items-center gap-2 font-display text-lg">
              <Languages className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              {t("settings.language")}
            </h2>
            <LanguageMenu />
            <p className="mt-2 text-xs text-[var(--muted)]">{t("settings.languageHint")}</p>
          </section>

          <section className="panel p-5">
            <h2 className="mb-3 flex items-center gap-2 font-display text-lg">
              <ImageIcon className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              {t("settings.imagePolicy")}
            </h2>
            <label className="flex cursor-pointer items-start gap-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                checked={detail.autoImagesEnabled}
                disabled={settingsMutation.isPending}
                onChange={(event) => settingsMutation.mutate(event.target.checked)}
              />
              <span>
                {detail.autoImagesEnabled
                  ? t("settings.imagePolicyOn")
                  : t("settings.imagePolicyOff")}
                <span className="mt-1 block text-xs text-[var(--muted)]">
                  {t("settings.imagePolicyPc")}
                </span>
              </span>
            </label>
          </section>
        </aside>
      </div>

      <section className="panel mt-6 p-5">
        <h2 className="mb-3 flex items-center gap-2 font-display text-lg">
          <KeyRound className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
          {t("settings.apiToken")}
        </h2>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="password"
            className="input"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={t("settings.tokenPlaceholder")}
            autoComplete="off"
            aria-label={t("settings.apiToken")}
            disabled={tokenBusy}
          />
          <button
            type="button"
            className="btn shrink-0"
            disabled={tokenBusy}
            onClick={() => void saveToken()}
          >
            {tokenSaved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            {tokenBusy
              ? t("common.loading")
              : tokenSaved
                ? t("settings.tokenSaved")
                : t("settings.saveToken")}
          </button>
        </div>
        {tokenError && (
          <p role="alert" className="mt-2 text-xs text-[var(--text)]">
            {tokenError}
          </p>
        )}
        <p className="mt-2 text-xs text-[var(--muted)]">{t("settings.apiTokenHint")}</p>
      </section>

      <section className="card mt-6 p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl">{t("settings.mcpConfig")}</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">{t("settings.mcpConfigHint")}</p>
          </div>
          <button type="button" className="btn text-xs" onClick={() => void copySnippet()}>
            {copied ? <Check className="h-3.5 w-3.5" /> : <Clipboard className="h-3.5 w-3.5" />}
            {copied ? t("common.saved") : t("settings.copyConfig")}
          </button>
        </div>
        <pre className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4 text-xs leading-relaxed text-[var(--muted)]">
          {mcpSnippet}
        </pre>
        <p className="mt-3 text-xs text-[var(--muted)]">
          HTTP MCP: <code className="text-[var(--accent)]">{httpUrl}</code>
        </p>
      </section>

      <section className="panel mt-6 p-5">
        <h2 className="font-display text-lg">{t("settings.dangerZone")}</h2>
        <p className="mt-2 text-sm text-[var(--muted)]">{t("settings.dangerHint")}</p>
        <button
          type="button"
          className="btn mt-4"
          onClick={() => {
            if (!window.confirm(t("settings.lockConfirm"))) return;
            void clearSession()
              .catch(() => undefined)
              .finally(() => window.location.reload());
          }}
        >
          <KeyRound className="h-4 w-4" />
          {t("settings.lockCodex")}
        </button>
      </section>
    </div>
  );
}
