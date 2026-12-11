import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Flag, Heart, Package, Shield, Sparkles, UserRound } from "lucide-react";
import { ImageCredit } from "@/components/ImageCredit";
import { Markdown } from "@/components/Markdown";
import { Portrait } from "@/components/Portrait";
import { ImageUpload } from "@/components/ImageUpload";
import { StatBar, MasteryBar } from "@/components/Bars";
import { RelationshipChip } from "@/components/RelationshipChip";
import { EventCard } from "@/components/cards/EventCard";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, ErrorState, PageLoading } from "@/components/States";
import { TruncatedNotice } from "@/components/TruncatedNotice";
import { getCharacter } from "@/lib/api";
import { cn, statusDot } from "@/lib/format";

export function CharacterDetailPage() {
  const { campaign: slug, character: characterRef } = useParams<{
    campaign: string;
    character: string;
  }>();
  const { t } = useTranslation();
  const characterQuery = useQuery({
    queryKey: ["character", slug, characterRef],
    queryFn: () => getCharacter(slug!, characterRef!),
    enabled: Boolean(slug && characterRef),
  });

  if (characterQuery.isLoading) return <PageLoading />;
  if (characterQuery.isError) {
    return (
      <ErrorState error={characterQuery.error} onRetry={() => void characterQuery.refetch()} />
    );
  }
  const character = characterQuery.data?.character;
  if (!character) return <EmptyState title={t("characters.detail.notFound")} />;

  const bioSections = [
    { title: t("characters.detail.bio"), content: character.description },
    { title: t("characters.detail.personality"), content: character.personality },
    { title: t("characters.detail.backstory"), content: character.backstory },
    { title: t("characters.detail.appearance"), content: character.appearance },
  ].filter((section) => Boolean(section.content));

  return (
    <div>
      <Link to={`/c/${slug}/characters`} className="btn btn-ghost mb-5 text-xs">
        <ArrowLeft className="h-3.5 w-3.5" />
        {t("common.back")}
      </Link>

      <TruncatedNotice collections={character.truncated} className="mb-5" />

      <div className="grid gap-7 lg:grid-cols-[300px_1fr]">
        <aside className="space-y-4">
          <div className="card overflow-hidden">
            <div className="aspect-[3/4]">
              <Portrait
                name={character.name}
                imageUrl={character.imageUrl}
                placeholder={character.placeholder}
                alt={t("characters.detail.portraitAlt", { name: character.name })}
              />
            </div>
          </div>
          <ImageUpload
            campaign={slug!}
            entityType="character"
            entity={character.id}
            hasImage={Boolean(character.imageUrl)}
            label={
              character.role === "pc" ? t("characters.detail.uploadPortrait") : t("common.upload")
            }
          />
          <ImageCredit attribution={character.imageAttribution} />
          {character.role === "pc" && !character.imageUrl && (
            <p className="text-xs leading-relaxed text-[var(--muted)]">
              {t("characters.detail.pcPlaceholder")}
            </p>
          )}
          <div className="panel space-y-3 p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--muted)]">{t("characters.roleFilter")}</span>
              <span className="badge">{t(`roles.${character.role}`)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--muted)]">{t("characters.statusFilter")}</span>
              <span className="inline-flex items-center gap-1.5 text-xs">
                <span className={cn("h-1.5 w-1.5 rounded-full", statusDot(character.status))} />
                {t(`status.${character.status}`, character.status)}
              </span>
            </div>
            {character.aliases.length > 0 && (
              <div>
                <p className="mb-1 text-[var(--muted)]">{t("common.aliases")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {character.aliases.map((alias) => (
                    <span key={alias} className="badge">
                      {alias}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {character.tags.length > 0 && (
              <div>
                <p className="mb-1 text-[var(--muted)]">{t("common.tags")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {character.tags.map((tag) => (
                    <span key={tag} className="badge">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>

        <div className="min-w-0 space-y-7">
          <PageHeader
            eyebrow={character.role === "pc" ? t("roles.pc") : t("roles.npc")}
            title={character.name}
            subtitle={character.summary ?? undefined}
            action={
              character.relationship ? (
                <RelationshipChip relationship={character.relationship} />
              ) : undefined
            }
          />

          {bioSections.length > 0 && (
            <section className="card space-y-5 p-6">
              {bioSections.map((section) => (
                <div key={section.title}>
                  <h2 className="mb-2 flex items-center gap-2 font-display text-lg">
                    <UserRound className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                    {section.title}
                  </h2>
                  <Markdown>{section.content!}</Markdown>
                </div>
              ))}
            </section>
          )}

          <div className="grid gap-6 xl:grid-cols-2">
            <section className="panel p-5">
              <h2 className="mb-4 flex items-center gap-2 font-display text-lg">
                <Shield className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                {t("characters.detail.stats")}
              </h2>
              {character.stats.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">{t("characters.detail.noStats")}</p>
              ) : (
                <div className="space-y-4">
                  {character.stats.map((stat) => (
                    <StatBar key={stat.key} stat={stat} />
                  ))}
                </div>
              )}
            </section>

            <section className="panel p-5">
              <h2 className="mb-4 flex items-center gap-2 font-display text-lg">
                <Sparkles className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                {t("characters.detail.skills")}
              </h2>
              {character.skills.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">{t("characters.detail.noSkills")}</p>
              ) : (
                <div className="space-y-4">
                  {character.skills.map((skill) => (
                    <MasteryBar
                      key={skill.skillId}
                      name={`${skill.icon} ${skill.name}`}
                      mastery={skill.mastery}
                      rank={skill.rank}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <section className="panel p-5">
              <h2 className="mb-4 flex items-center gap-2 font-display text-lg">
                <Package className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                {t("characters.detail.inventory")}
              </h2>
              {character.inventory.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">{t("characters.detail.noInventory")}</p>
              ) : (
                <ul className="space-y-2">
                  {character.inventory.map((entry) => (
                    <li
                      key={entry.itemId}
                      className="flex items-start justify-between gap-3 rounded-lg border border-[var(--border)] p-3"
                    >
                      <div>
                        <p className="text-sm">
                          <span aria-hidden="true">{entry.icon}</span> {entry.name}
                        </p>
                        {entry.notes && (
                          <p className="mt-1 text-xs text-[var(--muted)]">{entry.notes}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {entry.quantity > 1 && <span className="badge">×{entry.quantity}</span>}
                        {entry.equipped && (
                          <span className="badge badge-accent">{t("items.equipped")}</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel p-5">
              <h2 className="mb-4 flex items-center gap-2 font-display text-lg">
                <Heart className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                {t("characters.detail.relationships")}
              </h2>
              {character.relationships.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">
                  {t("characters.detail.noRelationships")}
                </p>
              ) : (
                <ul className="space-y-3">
                  {character.relationships.map((relationship) => {
                    const otherId =
                      relationship.fromCharacterId === character.id
                        ? relationship.toCharacterId
                        : relationship.fromCharacterId;
                    const otherName =
                      relationship.fromCharacterId === character.id
                        ? relationship.toName
                        : relationship.fromName;
                    return (
                      <li
                        key={relationship.id}
                        className="rounded-lg border border-[var(--border)] p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Link
                            to={`/c/${slug}/characters/${otherId}`}
                            className="text-sm text-[var(--accent)] hover:underline"
                          >
                            {otherName}
                          </Link>
                          <RelationshipChip
                            relationship={{
                              kind: relationship.kind,
                              affinity: relationship.affinity,
                              trust: relationship.trust,
                              notes: relationship.notes,
                            }}
                          />
                        </div>
                        {relationship.notes && (
                          <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
                            {relationship.notes}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {character.factions.length > 0 && (
                <div className="mt-5 border-t border-[var(--border)] pt-4">
                  <h3 className="mb-2 flex items-center gap-2 text-xs uppercase tracking-wider text-[var(--muted)]">
                    <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("characters.detail.factions")}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {character.factions.map((faction) => (
                      <Link
                        key={faction.factionId}
                        to={`/c/${slug}/factions/${faction.factionId}`}
                        className="badge hover:text-[var(--accent)]"
                      >
                        {faction.name}
                        {faction.rank ? ` · ${faction.rank}` : ""}
                        {faction.status === "former" ? ` · ${t("status.former")}` : ""}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          <section>
            <h2 className="mb-4 font-display text-2xl">{t("characters.detail.timeline")}</h2>
            {character.events.length === 0 ? (
              <p className="text-sm text-[var(--muted)]">{t("characters.detail.noTimeline")}</p>
            ) : (
              <div className="space-y-4">
                {character.events.map((event) => (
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
