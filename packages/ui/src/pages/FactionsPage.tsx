import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Flag, Search } from "lucide-react";
import { useCampaign } from "@/components/CampaignLayout";
import { FactionCard } from "@/components/cards/FactionCard";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, ErrorState, PageLoading } from "@/components/States";
import { listFactions } from "@/lib/api";
import { useDebouncedValue } from "@/lib/hooks";

export function FactionsPage() {
  const { campaign: slug } = useCampaign();
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const debouncedQ = useDebouncedValue(q);

  const factionsQuery = useInfiniteQuery({
    queryKey: ["factions", slug, debouncedQ, status],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      listFactions(slug, {
        ...(debouncedQ ? { q: debouncedQ } : {}),
        ...(status ? { status } : {}),
        limit: 50,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
  const factions = factionsQuery.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div>
      <PageHeader
        eyebrow={t("app.subtitle")}
        title={t("factions.title")}
        subtitle={t("factions.subtitle")}
      />
      <div className="panel mb-6 grid gap-3 p-4 md:grid-cols-[1fr_200px]">
        <label className="relative block">
          <span className="sr-only">{t("common.search")}</span>
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--muted)]" />
          <input
            className="input pl-9"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder={t("factions.searchPlaceholder")}
          />
        </label>
        <label>
          <span className="sr-only">{t("factions.statusFilter")}</span>
          <select
            className="select"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            aria-label={t("factions.statusFilter")}
          >
            <option value="">
              {t("factions.statusFilter")}: {t("common.all")}
            </option>
            <option value="active">{t("status.active")}</option>
            <option value="hidden">{t("status.hidden")}</option>
            <option value="disbanded">{t("status.disbanded")}</option>
            <option value="destroyed">{t("status.destroyed")}</option>
          </select>
        </label>
      </div>

      {factionsQuery.isLoading ? (
        <PageLoading />
      ) : factionsQuery.isError ? (
        <ErrorState error={factionsQuery.error} onRetry={() => void factionsQuery.refetch()} />
      ) : factions.length > 0 ? (
        <div className="space-y-6">
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {factions.map((faction) => (
              <FactionCard key={faction.id} faction={faction} campaign={slug} />
            ))}
          </div>
          {factionsQuery.hasNextPage && (
            <div className="text-center">
              <button
                type="button"
                className="btn"
                disabled={factionsQuery.isFetchingNextPage}
                onClick={() => void factionsQuery.fetchNextPage()}
              >
                {factionsQuery.isFetchingNextPage ? t("common.loading") : t("common.showMore")}
              </button>
            </div>
          )}
        </div>
      ) : (
        <EmptyState
          title={t("factions.none", "No factions yet")}
          icon={<Flag className="h-9 w-9" />}
        />
      )}
    </div>
  );
}
