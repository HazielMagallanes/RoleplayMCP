import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ArrowRight, CalendarDays, Flag, Package, ScrollText, Users } from "lucide-react";
import { useCampaign } from "@/components/CampaignLayout";
import { Markdown } from "@/components/Markdown";
import { CharacterCard } from "@/components/cards/CharacterCard";
import { EventCard } from "@/components/cards/EventCard";
import { FactionCard } from "@/components/cards/FactionCard";
import { WorldSectionCard } from "@/components/cards/WorldSectionCard";
import { EmptyState, ErrorState, PageLoading } from "@/components/States";
import { TruncatedNotice } from "@/components/TruncatedNotice";
import { getCampaignOverview } from "@/lib/api";
import { formatDate, formatWorldDate } from "@/lib/format";

export function OverviewPage() {
  const { campaign: slug } = useCampaign();
  const { t, i18n } = useTranslation();
  const overviewQuery = useQuery({
    queryKey: ["overview", slug],
    queryFn: () => getCampaignOverview(slug),
  });

  if (overviewQuery.isLoading) return <PageLoading />;
  if (overviewQuery.isError || !overviewQuery.data) {
    return <ErrorState error={overviewQuery.error} onRetry={() => void overviewQuery.refetch()} />;
  }

  const overview = overviewQuery.data;
  const campaign = overview.campaign;
  const date = formatWorldDate(
    campaign.worldYear,
    campaign.worldDateLabel,
    campaign.worldTimeOfDay,
    t("overview.undated"),
    t("common.yearLabel"),
  );
  const sections = overview.sections.slice(0, 3);
  const events = overview.recentEvents.slice(0, 4);
  const npcs = overview.keyNpcs.slice(0, 4);
  const factions = overview.factions.slice(0, 3);

  return (
    <div className="space-y-10">
      <TruncatedNotice collections={overview.truncated} />
      <section className="card card-flat relative overflow-hidden p-6 md:p-9">
        <div className="relative z-10 grid gap-8 lg:grid-cols-[1.4fr_0.6fr]">
          <div>
            <p className="text-[0.7rem] uppercase tracking-[0.24em] text-[var(--accent)]">
              {campaign.genre ?? t("app.subtitle")}
            </p>
            <h1 className="mt-2 font-display text-4xl leading-tight md:text-5xl">
              {campaign.name}
            </h1>
            {campaign.premise && (
              <p className="mt-4 max-w-2xl text-base leading-relaxed text-[color-mix(in_srgb,var(--text)_86%,var(--muted))]">
                {campaign.premise}
              </p>
            )}
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <span className="badge badge-accent">
                <CalendarDays className="h-3 w-3" aria-hidden="true" />
                {date}
              </span>
              {campaign.tone && <span className="badge">{campaign.tone}</span>}
              <span className="badge">
                {t("common.lastSaved")}:{" "}
                {formatDate(campaign.lastPlayedAt ?? campaign.updatedAt, i18n.language)}
              </span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 self-end sm:grid-cols-4 lg:grid-cols-2">
            {[
              { label: t("nav.characters"), value: overview.counts.characters, icon: Users },
              { label: t("nav.factions"), value: overview.counts.factions, icon: Flag },
              { label: t("nav.timeline"), value: overview.counts.events, icon: ScrollText },
              { label: t("nav.items"), value: overview.counts.items, icon: Package },
            ].map((item) => (
              <div key={item.label} className="panel p-3">
                <item.icon className="mb-2 h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                <p className="font-display text-2xl leading-none">{item.value}</p>
                <p className="mt-1 text-[11px] uppercase tracking-wider text-[var(--muted)]">
                  {item.label}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {campaign.storySoFar && (
        <section className="card p-6">
          <h2 className="mb-3 font-display text-2xl">{t("overview.storySoFar")}</h2>
          <Markdown className="max-w-4xl">{campaign.storySoFar}</Markdown>
        </section>
      )}

      <section>
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl">{t("overview.playerCharacters")}</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">{t("characters.subtitle")}</p>
          </div>
          <Link to={`/c/${slug}/characters`} className="btn btn-ghost text-xs">
            {t("nav.characters")}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        {overview.playerCharacters.length === 0 ? (
          <EmptyState title={t("overview.noCharacters")} />
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {overview.playerCharacters.map((character) => (
              <CharacterCard key={character.id} character={character} campaign={slug} />
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl">{t("overview.worldState")}</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">{t("world.subtitle")}</p>
          </div>
          <Link to={`/c/${slug}/world`} className="btn btn-ghost text-xs">
            {t("nav.world")}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        {sections.length === 0 ? (
          <EmptyState title={t("overview.noWorldState")} />
        ) : (
          <div className="grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
            {sections.map((section) => (
              <WorldSectionCard key={section.id} section={section} />
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-8 xl:grid-cols-2">
        <section>
          <div className="mb-4 flex items-end justify-between gap-3">
            <h2 className="font-display text-2xl">{t("overview.recentEvents")}</h2>
            <Link to={`/c/${slug}/timeline`} className="btn btn-ghost text-xs">
              {t("nav.timeline")}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {events.length === 0 ? (
            <EmptyState title={t("overview.noEvents")} />
          ) : (
            <div className="space-y-4">
              {events.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
          )}
        </section>

        <section>
          <div className="mb-4 flex items-end justify-between gap-3">
            <h2 className="font-display text-2xl">{t("overview.keyCharacters")}</h2>
            <Link to={`/c/${slug}/characters`} className="btn btn-ghost text-xs">
              {t("nav.characters")}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {npcs.length === 0 ? (
            <EmptyState title={t("overview.noCharacters")} />
          ) : (
            <div className="grid grid-cols-2 gap-4">
              {npcs.map((character) => (
                <CharacterCard key={character.id} character={character} campaign={slug} />
              ))}
            </div>
          )}
        </section>
      </div>

      <section>
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl">{t("overview.factions")}</h2>
            <p className="mt-1 text-sm text-[var(--muted)]">{t("factions.subtitle")}</p>
          </div>
          <Link to={`/c/${slug}/factions`} className="btn btn-ghost text-xs">
            {t("nav.factions")}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        {factions.length === 0 ? (
          <EmptyState title={t("factions.none", "No factions yet")} />
        ) : (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {factions.map((faction) => (
              <FactionCard key={faction.id} faction={faction} campaign={slug} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
