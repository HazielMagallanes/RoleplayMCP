import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Image as ImageIcon, Languages } from "lucide-react";
import { bestForeground } from "@roleplay/contracts";
import type { CampaignShell } from "@/lib/types";
import { updateSettings } from "@/lib/api";
import { LanguageMenu } from "@/components/LanguageMenu";
import { themeStyle } from "@/lib/theme";

function ImagePolicy({
  campaign,
  autoImagesEnabled,
  allowAnyImageHost,
}: {
  campaign: string;
  autoImagesEnabled: boolean;
  allowAnyImageHost: boolean;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const settingsMutation = useMutation({
    mutationFn: (next: { autoImagesEnabled?: boolean; allowAnyImageHost?: boolean }) =>
      updateSettings(campaign, next),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["campaign", campaign] });
    },
  });

  return (
    <section className="panel p-5">
      <h2 className="mb-3 flex items-center gap-2 font-display text-lg">
        <ImageIcon className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
        {t("settings.imagePolicy")}
      </h2>
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
          aria-label={t("settings.imagePolicy")}
          checked={autoImagesEnabled}
          disabled={settingsMutation.isPending}
          onChange={(event) => settingsMutation.mutate({ autoImagesEnabled: event.target.checked })}
        />
        <span>
          {autoImagesEnabled ? t("settings.imagePolicyOn") : t("settings.imagePolicyOff")}
          <span className="mt-1 block text-xs text-[var(--muted)]">
            {t("settings.imagePolicyPc")}
          </span>
        </span>
      </label>

      <div className="mt-4 border-t border-[var(--border)] pt-4">
        <h3 className="mb-2 font-display text-sm">{t("settings.imageHosts")}</h3>
        <label className="flex cursor-pointer items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
            aria-label={t("settings.imageHostAllowAny")}
            checked={allowAnyImageHost}
            disabled={settingsMutation.isPending}
            onChange={(event) => {
              const next = event.target.checked;
              if (next && !window.confirm(t("settings.imageHostConfirm"))) return;
              settingsMutation.mutate({ allowAnyImageHost: next });
            }}
          />
          <span>
            {t("settings.imageHostAllowAny")}
            <span className="mt-1 block text-xs text-[var(--muted)]">
              {t("settings.imageHostHint")}
            </span>
          </span>
        </label>
        {allowAnyImageHost && (
          <p
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300/40 bg-amber-300/10 p-3 text-xs text-amber-100"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
            <span>{t("settings.imageHostWarning")}</span>
          </p>
        )}
      </div>

      {settingsMutation.isError && (
        <p role="alert" className="mt-3 text-xs text-[var(--text)]">
          {settingsMutation.error instanceof Error
            ? settingsMutation.error.message
            : t("common.error")}
        </p>
      )}
    </section>
  );
}

export function ThemeSidebar({
  campaign,
  detail,
  theme,
}: {
  campaign: string;
  detail: CampaignShell;
  theme: CampaignShell["theme"];
}) {
  const { t } = useTranslation();
  return (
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
          <span
            className="btn btn-primary mt-4"
            style={{
              backgroundColor: theme.accent,
              borderColor: theme.accent,
              color: bestForeground(theme.accent),
            }}
          >
            {t("settings.previewAction")}
          </span>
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

      <ImagePolicy
        campaign={campaign}
        autoImagesEnabled={detail.autoImagesEnabled}
        allowAnyImageHost={detail.allowAnyImageHost}
      />
    </aside>
  );
}
