import type { CharacterSummary } from "@roleplay/contracts";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Star } from "lucide-react";
import { Portrait } from "@/components/Portrait";
import { RelationshipChip } from "@/components/RelationshipChip";
import { cn, statusDot } from "@/lib/format";

export function CharacterCard({
  character,
  campaign,
}: {
  character: CharacterSummary;
  campaign: string;
}) {
  const { t } = useTranslation();
  return (
    <Link
      to={`/c/${campaign}/characters/${character.id}`}
      className="card card-hover group block overflow-hidden"
    >
      <article>
        <div className="relative aspect-[3/4] overflow-hidden">
          <Portrait
            name={character.name}
            imageUrl={character.imageUrl}
            placeholder={character.placeholder}
            alt={t("characters.detail.portraitAlt", { name: character.name })}
            imgClassName="transition-transform duration-500 group-hover:scale-[1.03]"
          />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent p-3 pt-10">
            <div className="flex flex-wrap gap-1.5">
              <span className="badge border-white/20 bg-black/30 text-white/80">
                {t(`roles.${character.role}`)}
              </span>
              <span className="badge border-white/20 bg-black/30 text-white/80">
                <span className={cn("h-1.5 w-1.5 rounded-full", statusDot(character.status))} />
                {t(`status.${character.status}`, character.status)}
              </span>
            </div>
          </div>
          {character.importance >= 4 && (
            <span className="absolute right-3 top-3 rounded-full border border-white/20 bg-black/40 p-1.5 text-amber-300">
              <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span className="sr-only">{t("overview.keyCharacters")}</span>
            </span>
          )}
        </div>
        <div className="space-y-3 p-4">
          <div className="flex items-start justify-between gap-2">
            <h2 className="font-display text-lg leading-tight text-[var(--text)]">
              {character.name}
            </h2>
            {character.relationship && (
              <RelationshipChip relationship={character.relationship} compact />
            )}
          </div>
          {character.summary && (
            <p className="line-clamp-2 text-sm leading-relaxed text-[var(--muted)]">
              {character.summary}
            </p>
          )}
          {character.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {character.tags.slice(0, 4).map((tag) => (
                <span key={tag} className="badge">
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      </article>
    </Link>
  );
}
