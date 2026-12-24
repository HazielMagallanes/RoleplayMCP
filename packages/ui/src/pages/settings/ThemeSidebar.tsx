import { useTranslation } from "react-i18next";
import { Languages } from "lucide-react";
import type { CampaignShell } from "@/lib/types";
import { LanguageMenu } from "@/components/LanguageMenu";
import { themeStyle } from "@/lib/theme";

export function ThemeSidebar({
  detail,
  theme,
}: {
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
    </aside>
  );
}
