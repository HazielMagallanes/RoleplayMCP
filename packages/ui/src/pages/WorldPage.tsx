import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Globe2 } from "lucide-react";
import { useCampaign } from "@/components/CampaignLayout";
import { WorldSectionCard } from "@/components/cards/WorldSectionCard";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, ErrorState, PageLoading } from "@/components/States";
import { TruncatedNotice } from "@/components/TruncatedNotice";
import { getWorld } from "@/lib/api";

export function WorldPage() {
  const { campaign: slug } = useCampaign();
  const { t } = useTranslation();
  const worldQuery = useQuery({ queryKey: ["world", slug], queryFn: () => getWorld(slug) });

  return (
    <div>
      <PageHeader
        eyebrow={t("app.subtitle")}
        title={t("world.title")}
        subtitle={t("world.subtitle")}
      />
      <TruncatedNotice collections={worldQuery.data?.truncated} className="mb-5" />
      {worldQuery.isLoading ? (
        <PageLoading />
      ) : worldQuery.isError ? (
        <ErrorState error={worldQuery.error} onRetry={() => void worldQuery.refetch()} />
      ) : worldQuery.data && worldQuery.data.sections.length > 0 ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {worldQuery.data.sections.map((section) => (
            <WorldSectionCard key={section.id} section={section} />
          ))}
        </div>
      ) : (
        <EmptyState title={t("world.empty")} icon={<Globe2 className="h-9 w-9" />} />
      )}
    </div>
  );
}
