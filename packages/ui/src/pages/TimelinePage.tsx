import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ScrollText } from "lucide-react";
import { useCampaign } from "@/components/CampaignLayout";
import { EventCard } from "@/components/cards/EventCard";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, ErrorState, PageLoading } from "@/components/States";
import { TruncatedNotice } from "@/components/TruncatedNotice";
import { listEvents } from "@/lib/api";

export function TimelinePage() {
  const { campaign: slug } = useCampaign();
  const { t } = useTranslation();
  const [includeTurns, setIncludeTurns] = useState(false);
  const [kind, setKind] = useState("");

  const eventsQuery = useInfiniteQuery({
    queryKey: ["events", slug, includeTurns, kind],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      listEvents(slug, {
        includeTurns,
        limit: 50,
        ...(kind ? { kind } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const events = eventsQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const truncated = [
    ...new Set(eventsQuery.data?.pages.flatMap((page) => page.truncated ?? []) ?? []),
  ];
  const grouped = new Map<number | "undated", typeof events>();
  for (const event of events) {
    const key = event.worldYear ?? "undated";
    const list = grouped.get(key) ?? [];
    list.push(event);
    grouped.set(key, list);
  }

  return (
    <div>
      <PageHeader
        eyebrow={t("app.subtitle")}
        title={t("timeline.title")}
        subtitle={t("timeline.subtitle")}
      />
      <TruncatedNotice collections={truncated} className="mb-5" />
      <div className="panel mb-6 flex flex-wrap items-center gap-4 p-4">
        <label className="inline-flex items-center gap-2 text-sm text-[var(--muted)]">
          <span>{t("timeline.kindFilter")}</span>
          <select
            className="select w-auto py-1.5"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
            aria-label={t("timeline.kindFilter")}
          >
            <option value="">{t("common.all")}</option>
            <option value="scene">{t("event.scene")}</option>
            <option value="milestone">{t("event.milestone")}</option>
            <option value="session">{t("event.session")}</option>
            <option value="turn">{t("event.turn")}</option>
          </select>
        </label>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--muted)]">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[var(--accent)]"
            checked={includeTurns}
            onChange={(event) => setIncludeTurns(event.target.checked)}
          />
          {includeTurns ? t("timeline.hideTurns") : t("timeline.showTurns")}
        </label>
        {!includeTurns && (
          <span className="text-xs text-[var(--muted)]">{t("timeline.turnsHidden")}</span>
        )}
      </div>

      {eventsQuery.isLoading ? (
        <PageLoading />
      ) : eventsQuery.isError ? (
        <ErrorState error={eventsQuery.error} onRetry={() => void eventsQuery.refetch()} />
      ) : events.length === 0 ? (
        <EmptyState title={t("timeline.none")} icon={<ScrollText className="h-9 w-9" />} />
      ) : (
        <div className="space-y-10">
          {[...grouped.entries()].map(([year, yearEvents]) => (
            <section key={String(year)}>
              <h2 className="mb-4 flex items-center gap-3 font-display text-2xl">
                {year === "undated" ? t("timeline.undated") : t("common.year", { year })}
                <span className="h-px flex-1 bg-[var(--border)]" />
                <span className="text-xs font-normal uppercase tracking-wider text-[var(--muted)]">
                  {t("common.events", { count: yearEvents.length })}
                </span>
              </h2>
              <div className="space-y-4">
                {yearEvents.map((event) => (
                  <EventCard key={event.id} event={event} />
                ))}
              </div>
            </section>
          ))}
          {eventsQuery.hasNextPage && (
            <div className="pt-2 text-center">
              <button
                type="button"
                className="btn"
                disabled={eventsQuery.isFetchingNextPage}
                onClick={() => void eventsQuery.fetchNextPage()}
              >
                {eventsQuery.isFetchingNextPage ? t("common.loading") : t("timeline.loadMore")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
