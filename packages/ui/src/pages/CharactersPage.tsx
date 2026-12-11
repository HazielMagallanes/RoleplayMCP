import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Search, Users } from "lucide-react";
import { useCampaign } from "@/components/CampaignLayout";
import { CharacterCard } from "@/components/cards/CharacterCard";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, ErrorState, PageLoading } from "@/components/States";
import { listCharacters } from "@/lib/api";
import { useDebouncedValue } from "@/lib/hooks";

export function CharactersPage() {
  const { campaign: slug } = useCampaign();
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const debouncedQ = useDebouncedValue(q);

  const charactersQuery = useInfiniteQuery({
    queryKey: ["characters", slug, debouncedQ, role, status],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      listCharacters(slug, {
        ...(debouncedQ ? { q: debouncedQ } : {}),
        ...(role ? { role } : {}),
        ...(status ? { status } : {}),
        limit: 50,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
  const characters = charactersQuery.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div>
      <PageHeader
        eyebrow={t("app.subtitle")}
        title={t("characters.title")}
        subtitle={t("characters.subtitle")}
      />
      <div className="panel mb-6 grid gap-3 p-4 md:grid-cols-[1fr_180px_180px]">
        <label className="relative block">
          <span className="sr-only">{t("common.search")}</span>
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--muted)]" />
          <input
            className="input pl-9"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder={t("characters.searchPlaceholder")}
          />
        </label>
        <label>
          <span className="sr-only">{t("characters.roleFilter")}</span>
          <select
            className="select"
            value={role}
            onChange={(event) => setRole(event.target.value)}
            aria-label={t("characters.roleFilter")}
          >
            <option value="">
              {t("characters.roleFilter")}: {t("common.all")}
            </option>
            <option value="pc">{t("roles.pc")}</option>
            <option value="npc">{t("roles.npc")}</option>
          </select>
        </label>
        <label>
          <span className="sr-only">{t("characters.statusFilter")}</span>
          <select
            className="select"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            aria-label={t("characters.statusFilter")}
          >
            <option value="">
              {t("characters.statusFilter")}: {t("common.all")}
            </option>
            <option value="alive">{t("status.alive")}</option>
            <option value="dead">{t("status.dead")}</option>
            <option value="missing">{t("status.missing")}</option>
          </select>
        </label>
      </div>

      {charactersQuery.isLoading ? (
        <PageLoading />
      ) : charactersQuery.isError ? (
        <ErrorState error={charactersQuery.error} onRetry={() => void charactersQuery.refetch()} />
      ) : characters.length > 0 ? (
        <div className="space-y-6">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {characters.map((character) => (
              <CharacterCard key={character.id} character={character} campaign={slug} />
            ))}
          </div>
          {charactersQuery.hasNextPage && (
            <div className="text-center">
              <button
                type="button"
                className="btn"
                disabled={charactersQuery.isFetchingNextPage}
                onClick={() => void charactersQuery.fetchNextPage()}
              >
                {charactersQuery.isFetchingNextPage ? t("common.loading") : t("common.showMore")}
              </button>
            </div>
          )}
        </div>
      ) : (
        <EmptyState title={t("common.noResults")} icon={<Users className="h-9 w-9" />} />
      )}
    </div>
  );
}
