import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, Navigate } from "react-router-dom";
import { BookOpen, ChevronRight, Sparkles } from "lucide-react";
import { DEFAULT_THEME } from "@roleplay/contracts";
import { listCampaigns } from "@/lib/api";
import { applyTheme } from "@/lib/theme";
import { LanguageMenu } from "@/components/LanguageMenu";
import { EmptyState, ErrorState, PageLoading } from "@/components/States";
import { TruncatedNotice } from "@/components/TruncatedNotice";
import { formatWorldDate } from "@/lib/format";

export function HomePage() {
  const { t } = useTranslation();
  const campaignsQuery = useQuery({ queryKey: ["campaigns"], queryFn: listCampaigns });

  useEffect(() => {
    applyTheme(DEFAULT_THEME);
  }, []);

  if (campaignsQuery.isLoading) {
    return (
      <div className="page-shell py-16">
        <PageLoading />
      </div>
    );
  }
  if (campaignsQuery.isError) {
    return (
      <div className="page-shell py-16">
        <ErrorState error={campaignsQuery.error} onRetry={() => void campaignsQuery.refetch()} />
      </div>
    );
  }
  const campaigns = campaignsQuery.data?.campaigns ?? [];
  if (campaigns.length === 1 && campaigns[0]) {
    return <Navigate to={`/c/${campaigns[0].slug}`} replace />;
  }

  return (
    <>
      <a href="#main-content" className="skip-link">
        {t("common.skipToContent")}
      </a>
      <main id="main-content" tabIndex={-1} className="page-shell py-14">
        <header className="mb-10 flex flex-wrap items-start justify-between gap-6">
          <div>
            <p className="mb-2 inline-flex items-center gap-2 text-[0.7rem] uppercase tracking-[0.26em] text-[var(--accent)]">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              {t("app.subtitle")}
            </p>
            <h1 className="font-display text-4xl md:text-5xl">{t("home.title")}</h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--muted)]">
              {t("app.description")}
            </p>
          </div>
          <LanguageMenu />
        </header>

        <TruncatedNotice collections={campaignsQuery.data?.truncated} className="mb-6" />

        {campaigns.length === 0 ? (
          <EmptyState
            title={t("home.emptyTitle")}
            body={t("home.emptyBody")}
            icon={<Sparkles className="h-9 w-9" />}
          />
        ) : (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {campaigns.map((campaign) => (
              <Link
                key={campaign.id}
                to={`/c/${campaign.slug}`}
                className="card card-hover group flex flex-col justify-between p-6"
              >
                <div>
                  <p className="text-[0.65rem] uppercase tracking-[0.2em] text-[var(--accent)]">
                    {campaign.genre ?? campaign.system ?? t("nav.campaigns")}
                  </p>
                  <h2 className="mt-1 font-display text-2xl leading-tight">{campaign.name}</h2>
                  <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-[var(--muted)]">
                    {campaign.premise ?? campaign.genre ?? "—"}
                  </p>
                </div>
                <div className="mt-6 flex items-center justify-between gap-3 border-t border-[var(--border)] pt-4 text-xs text-[var(--muted)]">
                  <span>
                    {formatWorldDate(
                      campaign.worldYear,
                      campaign.worldDateLabel,
                      campaign.worldTimeOfDay,
                      t("overview.undated"),
                      t("common.yearLabel"),
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                    {t("home.cta")}
                    <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
