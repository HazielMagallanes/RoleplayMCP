import { useState } from "react";
import type { FactionSummary } from "@/lib/types";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Flag, Users } from "lucide-react";
import { cn, imageSrcSet, statusDot } from "@/lib/format";
import { mediaUrl } from "@/lib/backend";

export function FactionCard({ faction, campaign }: { faction: FactionSummary; campaign: string }) {
  const { t } = useTranslation();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imageUrl = faction.imageUrl && failedUrl !== faction.imageUrl ? faction.imageUrl : null;
  return (
    <Link
      to={`/c/${campaign}/factions/${faction.id}`}
      className="card card-hover group block overflow-hidden"
    >
      <article>
        <div className="relative flex aspect-[4/3] items-center justify-center overflow-hidden border-b border-[var(--border)] bg-[var(--elevated)]">
          <div
            className="absolute inset-0 opacity-70"
            style={{
              background:
                "radial-gradient(circle at 50% 35%, color-mix(in srgb, var(--accent) 22%, transparent), transparent 62%)",
            }}
          />
          {imageUrl ? (
            <img
              src={mediaUrl(imageUrl)}
              srcSet={imageSrcSet(faction.imageUrl)}
              sizes="(min-width: 1024px) 33vw, (min-width: 768px) 50vw, 100vw"
              alt={t("factions.emblemAlt", { name: faction.name })}
              loading="lazy"
              decoding="async"
              onError={() => setFailedUrl(faction.imageUrl)}
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            />
          ) : (
            <div className="relative z-10 flex flex-col items-center gap-3 text-[var(--accent)]">
              <Flag className="h-12 w-12" aria-hidden="true" />
              <span className="font-display text-2xl text-[var(--text)]">{faction.name}</span>
            </div>
          )}
          <span className="absolute left-3 top-3 badge border-white/20 bg-black/30 text-white/80">
            <span className={cn("h-1.5 w-1.5 rounded-full", statusDot(faction.status))} />
            {t(`status.${faction.status}`, faction.status)}
          </span>
        </div>
        <div className="space-y-3 p-4">
          <h2 className="font-display text-lg leading-tight">{faction.name}</h2>
          {faction.summary && (
            <p className="line-clamp-2 text-sm leading-relaxed text-[var(--muted)]">
              {faction.summary}
            </p>
          )}
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-[var(--muted)]">
              <span>{t("factions.influence")}</span>
              <span className="tabular-nums">
                {t("factions.influenceValue", { value: faction.influence })}
              </span>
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
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              {faction.memberCount}
            </span>
            {faction.standing !== null && (
              <span className="badge">
                {t("factions.reputation")}:{" "}
                {faction.standing > 0 ? `+${faction.standing}` : faction.standing}
              </span>
            )}
          </div>
        </div>
      </article>
    </Link>
  );
}
