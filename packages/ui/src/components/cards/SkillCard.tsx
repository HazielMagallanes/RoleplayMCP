import { useState } from "react";
import type { SkillView } from "@/lib/types";
import { useTranslation } from "react-i18next";
import { ChevronRight, Sparkles } from "lucide-react";
import { DetailsDialog } from "@/components/DetailsDialog";
import { IconTile } from "@/components/IconTile";
import { ImageCredit } from "@/components/ImageCredit";
import { ImageUpload } from "@/components/ImageUpload";
import { TruncatedNotice } from "@/components/TruncatedNotice";
import { MasteryBar } from "@/components/Bars";

export function SkillCard({ skill, campaign }: { skill: SkillView; campaign: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <>
      <article className="card card-hover group relative overflow-hidden">
        <div className="flex gap-4 p-4">
          <IconTile
            icon={skill.icon}
            imageUrl={skill.imageUrl}
            alt={t("skills.iconAlt", { name: skill.name })}
            className="h-20 w-20 shrink-0"
            emojiClassName="text-4xl"
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-display text-lg leading-tight">
                <button
                  type="button"
                  className="cursor-pointer text-left after:absolute after:inset-0 after:content-['']"
                  aria-label={t("common.openDetails", { name: skill.name })}
                  aria-haspopup="dialog"
                  onClick={() => setOpen(true)}
                >
                  {skill.name}
                </button>
              </h2>
              <ChevronRight
                className="h-4 w-4 shrink-0 text-[var(--muted)] transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </div>
            {skill.category && (
              <p className="text-xs uppercase tracking-wider text-[var(--muted)]">
                {skill.category}
              </p>
            )}
            {skill.description && (
              <p className="line-clamp-3 text-sm leading-relaxed text-[var(--muted)]">
                {skill.description}
              </p>
            )}
          </div>
        </div>
        <div className="space-y-3 border-t border-[var(--border)] px-4 py-3">
          <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {t("skills.holders")}
          </div>
          {skill.holders.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">{t("skills.unassigned")}</p>
          ) : (
            <div className="space-y-2.5">
              {skill.holders.map((holder) => (
                <MasteryBar
                  key={holder.characterId}
                  name={holder.characterName}
                  mastery={holder.mastery}
                  rank={holder.rank}
                />
              ))}
            </div>
          )}
          <ImageUpload
            campaign={campaign}
            entityType="skill"
            entity={skill.id}
            hasImage={Boolean(skill.imageUrl)}
            compact
            className="relative z-10"
          />
          <ImageCredit attribution={skill.imageAttribution} className="relative z-10" />
          <TruncatedNotice collections={skill.truncated} />
        </div>
      </article>
      {open && (
        <DetailsDialog title={skill.name} onClose={() => setOpen(false)}>
          <div className="space-y-4">
            <div className="flex gap-4">
              <IconTile
                icon={skill.icon}
                imageUrl={skill.imageUrl}
                alt={t("skills.iconAlt", { name: skill.name })}
                className="h-24 w-24 shrink-0"
                emojiClassName="text-5xl"
              />
              <div className="min-w-0 flex-1 space-y-2">
                {skill.category && (
                  <p className="text-xs uppercase tracking-wider text-[var(--muted)]">
                    {skill.category}
                  </p>
                )}
                {skill.description && (
                  <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text)]">
                    {skill.description}
                  </p>
                )}
              </div>
            </div>
            <section className="space-y-2 border-t border-[var(--border)] pt-3">
              <h3 className="text-xs uppercase tracking-wider text-[var(--muted)]">
                {t("skills.holders")}
              </h3>
              {skill.holders.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">{t("skills.unassigned")}</p>
              ) : (
                <div className="space-y-2.5">
                  {skill.holders.map((holder) => (
                    <MasteryBar
                      key={holder.characterId}
                      name={holder.characterName}
                      mastery={holder.mastery}
                      rank={holder.rank}
                    />
                  ))}
                </div>
              )}
            </section>
            <TruncatedNotice collections={skill.truncated} />
          </div>
        </DetailsDialog>
      )}
    </>
  );
}
