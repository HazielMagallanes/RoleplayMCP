import type { SkillView } from "@/lib/types";
import { useTranslation } from "react-i18next";
import { Sparkles } from "lucide-react";
import { IconTile } from "@/components/IconTile";
import { ImageCredit } from "@/components/ImageCredit";
import { ImageUpload } from "@/components/ImageUpload";
import { TruncatedNotice } from "@/components/TruncatedNotice";
import { MasteryBar } from "@/components/Bars";

export function SkillCard({ skill, campaign }: { skill: SkillView; campaign: string }) {
  const { t } = useTranslation();
  return (
    <article className="card card-hover overflow-hidden">
      <div className="flex gap-4 p-4">
        <IconTile
          icon={skill.icon}
          imageUrl={skill.imageUrl}
          alt={t("skills.iconAlt", { name: skill.name })}
          className="h-20 w-20 shrink-0"
          emojiClassName="text-4xl"
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <h2 className="font-display text-lg leading-tight">{skill.name}</h2>
          {skill.category && (
            <p className="text-xs uppercase tracking-wider text-[var(--muted)]">{skill.category}</p>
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
        />
        <ImageCredit attribution={skill.imageAttribution} />
        <TruncatedNotice collections={skill.truncated} />
      </div>
    </article>
  );
}
