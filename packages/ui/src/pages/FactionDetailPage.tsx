import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Flag, Globe2, Users } from "lucide-react";
import { ImageCredit } from "@/components/ImageCredit";
import { Markdown } from "@/components/Markdown";
import { ImageUpload } from "@/components/ImageUpload";
import { EventCard } from "@/components/cards/EventCard";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, ErrorState, PageLoading } from "@/components/States";
import { TruncatedNotice } from "@/components/TruncatedNotice";
import { getFaction } from "@/lib/api";
import { cn, statusDot } from "@/lib/format";
import { mediaUrl } from "@/lib/backend";

export function FactionDetailPage() {
  const { campaign: slug, faction: factionRef } = useParams<{
    campaign: string;
    faction: string;
  }>();
  const { t } = useTranslation();
  const factionQuery = useQuery({
    queryKey: ["faction", slug, factionRef],
    queryFn: () => getFaction(slug!, factionRef!),
    enabled: Boolean(slug && factionRef),
  });

  if (factionQuery.isLoading) return <PageLoading />;
  if (factionQuery.isError) {
    return <ErrorState error={factionQuery.error} onRetry={() => void factionQuery.refetch()} />;
  }
  const faction = factionQuery.data?.faction;
  const events = factionQuery.data?.events ?? [];
  if (!faction) return <EmptyState title={t("factions.notFound")} />;
  const emblemUrl = faction.imageUrl ? mediaUrl(faction.imageUrl) : null;

  return (
    <div>
      <Link to={`/c/${slug}/factions`} className="btn btn-ghost mb-5 text-xs">
        <ArrowLeft className="h-3.5 w-3.5" />
        {t("common.back")}
      </Link>

      <TruncatedNotice collections={faction.truncated} className="mb-5" />

      <div className="grid gap-7 lg:grid-cols-[320px_1fr]">
        <aside className="space-y-4">
          <div className="card overflow-hidden">
            <div className="relative flex aspect-square items-center justify-center bg-[var(--elevated)]">
              <div
                className="absolute inset-0 opacity-70"
                style={{
                  background:
                    "radial-gradient(circle at 50% 35%, color-mix(in srgb, var(--accent) 24%, transparent), transparent 62%)",
                }}
              />
              {emblemUrl ? (
                <img
                  src={emblemUrl}
                  alt={t("factions.emblemAlt", { name: faction.name })}
                  className="relative z-10 h-full w-full object-cover"
                />
              ) : (
                <Flag className="relative z-10 h-20 w-20 text-[var(--accent)]" aria-hidden="true" />
              )}
            </div>
          </div>
          <ImageUpload
            campaign={slug!}
            entityType="faction"
            entity={faction.id}
            hasImage={Boolean(faction.imageUrl)}
            label={t("factions.uploadEmblem")}
          />
          <ImageCredit attribution={faction.imageAttribution} />
          <div className="panel space-y-3 p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--muted)]">{t("factions.statusFilter")}</span>
              <span className="inline-flex items-center gap-1.5 text-xs">
                <span className={cn("h-1.5 w-1.5 rounded-full", statusDot(faction.status))} />
                {t(`status.${faction.status}`, faction.status)}
              </span>
            </div>
            <div>
              <div className="mb-1.5 flex justify-between text-xs text-[var(--muted)]">
                <span>{t("factions.influence")}</span>
                <span>{t("factions.influenceValue", { value: faction.influence })}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)]"
                  style={{ width: `${faction.influence}%` }}
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={faction.influence}
                  aria-label={t("factions.influence")}
                />
              </div>
            </div>
            {faction.headquarters && (
              <p className="text-xs">
                <span className="text-[var(--muted)]">{t("factions.headquarters")}: </span>
                {faction.headquarters}
              </p>
            )}
            {faction.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {faction.tags.map((tag) => (
                  <span key={tag} className="badge">
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        </aside>

        <div className="min-w-0 space-y-7">
          <PageHeader
            eyebrow={t("factions.detail")}
            title={faction.name}
            subtitle={faction.summary ?? undefined}
          />

          <div className="grid gap-6 xl:grid-cols-2">
            {[
              { title: t("factions.description"), content: faction.description },
              { title: t("factions.ideology"), content: faction.ideology },
              { title: t("factions.goals"), content: faction.goals },
              { title: t("factions.agenda"), content: faction.currentAgenda },
              { title: t("factions.resources"), content: faction.resources },
            ]
              .filter((entry) => Boolean(entry.content))
              .map((entry) => (
                <section key={entry.title} className="card p-5">
                  <h2 className="mb-2 flex items-center gap-2 font-display text-lg">
                    <Globe2 className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                    {entry.title}
                  </h2>
                  <Markdown>{entry.content!}</Markdown>
                </section>
              ))}
          </div>

          <section className="panel p-5">
            <h2 className="mb-4 flex items-center gap-2 font-display text-lg">
              <Users className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              {t("factions.members")}
            </h2>
            {faction.members.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">{t("factions.noMembers")}</p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {faction.members.map((member) => (
                  <li key={member.characterId}>
                    <Link
                      to={`/c/${slug}/characters/${member.characterId}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] p-3 text-sm hover:border-[var(--accent)]"
                    >
                      <span>{member.characterName}</span>
                      <span className="flex items-center gap-1.5">
                        {member.rank && <span className="badge">{member.rank}</span>}
                        <span
                          aria-hidden="true"
                          className={cn("h-1.5 w-1.5 rounded-full", statusDot(member.status))}
                        />
                        <span className="sr-only">
                          {t(`status.${member.status}`, member.status)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="grid gap-6 xl:grid-cols-2">
            <section className="panel p-5">
              <h2 className="mb-4 font-display text-lg">{t("factions.relations")}</h2>
              {faction.relations.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">{t("factions.noRelations")}</p>
              ) : (
                <ul className="space-y-2">
                  {faction.relations.map((relation) => (
                    <li
                      key={relation.id}
                      className="rounded-lg border border-[var(--border)] p-3 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          {relation.fromName} → {relation.toName}
                        </span>
                        <span className="badge">
                          {relation.kind} · {relation.affinity}
                        </span>
                      </div>
                      {relation.notes && (
                        <p className="mt-2 text-xs text-[var(--muted)]">{relation.notes}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel p-5">
              <h2 className="mb-4 font-display text-lg">{t("factions.reputation")}</h2>
              {faction.reputations.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">{t("factions.noReputation")}</p>
              ) : (
                <ul className="space-y-2">
                  {faction.reputations.map((reputation) => (
                    <li
                      key={reputation.characterId}
                      className="rounded-lg border border-[var(--border)] p-3 text-sm"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span>{reputation.characterName}</span>
                        <span className="badge badge-accent">{reputation.standing}</span>
                      </div>
                      {(reputation.title || reputation.notes) && (
                        <p className="mt-1 text-xs text-[var(--muted)]">
                          {[reputation.title, reputation.notes].filter(Boolean).join(" · ")}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section>
            <h2 className="mb-4 font-display text-2xl">{t("timeline.title")}</h2>
            {events.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">{t("timeline.none")}</p>
            ) : (
              <div className="space-y-4">
                {events.map((event) => (
                  <EventCard key={event.id} event={event} />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
