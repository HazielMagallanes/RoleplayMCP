import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Sparkles } from "lucide-react";
import { useCampaign } from "@/components/CampaignLayout";
import { SkillCard } from "@/components/cards/SkillCard";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, ErrorState, PageLoading } from "@/components/States";
import { listSkills } from "@/lib/api";

export function SkillsPage() {
  const { campaign: slug } = useCampaign();
  const { t } = useTranslation();
  const skillsQuery = useInfiniteQuery({
    queryKey: ["skills", slug],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      listSkills(slug, { limit: 50, ...(pageParam ? { cursor: pageParam } : {}) }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
  const skills = skillsQuery.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div>
      <PageHeader
        eyebrow={t("app.subtitle")}
        title={t("skills.title")}
        subtitle={t("skills.subtitle")}
      />
      {skillsQuery.isLoading ? (
        <PageLoading />
      ) : skillsQuery.isError ? (
        <ErrorState error={skillsQuery.error} onRetry={() => void skillsQuery.refetch()} />
      ) : skills.length > 0 ? (
        <div className="space-y-6">
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {skills.map((skill) => (
              <SkillCard key={skill.id} skill={skill} campaign={slug} />
            ))}
          </div>
          {skillsQuery.hasNextPage && (
            <div className="text-center">
              <button
                type="button"
                className="btn"
                disabled={skillsQuery.isFetchingNextPage}
                onClick={() => void skillsQuery.fetchNextPage()}
              >
                {skillsQuery.isFetchingNextPage ? t("common.loading") : t("common.showMore")}
              </button>
            </div>
          )}
        </div>
      ) : (
        <EmptyState title={t("skills.none")} icon={<Sparkles className="h-9 w-9" />} />
      )}
    </div>
  );
}
