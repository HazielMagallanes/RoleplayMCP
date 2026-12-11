import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Package, Search } from "lucide-react";
import { useCampaign } from "@/components/CampaignLayout";
import { ItemCard } from "@/components/cards/ItemCard";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, ErrorState, PageLoading } from "@/components/States";
import { listItems } from "@/lib/api";
import { useDebouncedValue } from "@/lib/hooks";

export function ItemsPage() {
  const { campaign: slug } = useCampaign();
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  const [rarity, setRarity] = useState("");
  const [type, setType] = useState("");
  const debouncedQ = useDebouncedValue(q);
  const debouncedType = useDebouncedValue(type);

  const itemsQuery = useInfiniteQuery({
    queryKey: ["items", slug, debouncedQ, rarity, debouncedType],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      listItems(slug, {
        ...(debouncedQ ? { q: debouncedQ } : {}),
        ...(rarity ? { rarity } : {}),
        ...(debouncedType ? { type: debouncedType } : {}),
        limit: 50,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
  const items = itemsQuery.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div>
      <PageHeader
        eyebrow={t("app.subtitle")}
        title={t("items.title")}
        subtitle={t("items.subtitle")}
      />
      <div className="panel mb-6 grid gap-3 p-4 md:grid-cols-[1fr_200px_200px]">
        <label className="relative block">
          <span className="sr-only">{t("common.search")}</span>
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--muted)]" />
          <input
            className="input pl-9"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder={t("items.searchPlaceholder")}
          />
        </label>
        <label>
          <span className="sr-only">{t("items.typeFilter")}</span>
          <input
            className="input"
            value={type}
            onChange={(event) => setType(event.target.value)}
            placeholder={t("items.typeFilter")}
            aria-label={t("items.typeFilter")}
          />
        </label>
        <label>
          <span className="sr-only">{t("items.rarityFilter")}</span>
          <select
            className="select"
            value={rarity}
            onChange={(event) => setRarity(event.target.value)}
            aria-label={t("items.rarityFilter")}
          >
            <option value="">
              {t("items.rarityFilter")}: {t("common.all")}
            </option>
            {["common", "uncommon", "rare", "epic", "legendary", "unique"].map((value) => (
              <option key={value} value={value}>
                {t(`items.rarity.${value}`, value)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {itemsQuery.isLoading ? (
        <PageLoading />
      ) : itemsQuery.isError ? (
        <ErrorState error={itemsQuery.error} onRetry={() => void itemsQuery.refetch()} />
      ) : items.length > 0 ? (
        <div className="space-y-6">
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => (
              <ItemCard key={item.id} item={item} campaign={slug} />
            ))}
          </div>
          {itemsQuery.hasNextPage && (
            <div className="text-center">
              <button
                type="button"
                className="btn"
                disabled={itemsQuery.isFetchingNextPage}
                onClick={() => void itemsQuery.fetchNextPage()}
              >
                {itemsQuery.isFetchingNextPage ? t("common.loading") : t("common.showMore")}
              </button>
            </div>
          )}
        </div>
      ) : (
        <EmptyState title={t("items.none")} icon={<Package className="h-9 w-9" />} />
      )}
    </div>
  );
}
