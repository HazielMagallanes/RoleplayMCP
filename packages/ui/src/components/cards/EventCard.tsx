import type { EventRecord } from "@roleplay/contracts";
import { useTranslation } from "react-i18next";
import { Flag, MapPin, Star, Users } from "lucide-react";
import { cn } from "@/lib/format";

export function EventCard({ event }: { event: EventRecord }) {
  const { t } = useTranslation();
  const date = [
    event.worldDateLabel,
    event.worldYear !== null && event.worldYear !== undefined
      ? t("common.year", { year: event.worldYear })
      : null,
    event.worldTimeOfDay,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <article className="card relative overflow-hidden p-5">
      <div
        className="absolute inset-y-0 left-0 w-1 bg-[var(--accent)] opacity-50"
        aria-hidden="true"
      />
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="badge badge-accent">{t(`event.${event.kind}`, event.kind)}</span>
        <span className="text-xs text-[var(--muted)]">{date || t("timeline.undated")}</span>
        <span
          role="img"
          className="ml-auto inline-flex items-center gap-0.5"
          aria-label={`${t("timeline.importance")} ${event.importance}/5`}
        >
          {Array.from({ length: 5 }).map((_, index) => (
            <Star
              key={index}
              className={cn(
                "h-3 w-3",
                index < event.importance
                  ? "fill-[var(--accent)] text-[var(--accent)]"
                  : "text-[var(--border)]",
              )}
              aria-hidden="true"
            />
          ))}
        </span>
      </div>
      <h3 className="font-display text-xl">{event.title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">{event.summary}</p>
      {event.details && (
        <details className="mt-3 text-sm text-[var(--muted)]">
          <summary className="cursor-pointer text-xs uppercase tracking-wider text-[var(--accent)]">
            {t("common.details")}
          </summary>
          <p className="mt-2 whitespace-pre-line leading-relaxed">{event.details}</p>
        </details>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {event.location && (
          <span className="badge">
            <MapPin className="h-3 w-3" aria-hidden="true" />
            {event.location}
          </span>
        )}
        {event.participants.length > 0 && (
          <span className="badge">
            <Users className="h-3 w-3" aria-hidden="true" />
            {event.participants.map((participant) => participant.name).join(", ")}
          </span>
        )}
        {event.factions.length > 0 && (
          <span className="badge">
            <Flag className="h-3 w-3" aria-hidden="true" />
            {event.factions.map((faction) => faction.name).join(", ")}
          </span>
        )}
        {event.tags.map((tag) => (
          <span key={tag} className="badge">
            #{tag}
          </span>
        ))}
      </div>
    </article>
  );
}
