import type { CharacterStat } from "@roleplay/contracts";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/format";

export function StatBar({ stat, className }: { stat: CharacterStat; className?: string }) {
  const min = stat.minValue;
  const max = stat.maxValue;
  const range = max === null ? 0 : max - min;
  const percent =
    max !== null && range > 0
      ? Math.min(100, Math.max(0, ((stat.value - min) / range) * 100))
      : null;
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-[var(--muted)]">{stat.name}</span>
        <span className="font-medium tabular-nums text-[var(--text)]">
          {stat.value}
          {max !== null && <span className="text-[var(--muted)]"> / {max}</span>}
        </span>
      </div>
      {percent !== null ? (
        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-[width]"
            style={{ width: `${percent}%` }}
            role="progressbar"
            aria-valuemin={min}
            aria-valuemax={max ?? min}
            aria-valuenow={stat.value}
            aria-label={stat.name}
          />
        </div>
      ) : (
        <div className="h-1.5 rounded-full bg-[var(--border)]" />
      )}
    </div>
  );
}

export function MasteryBar({
  name,
  mastery,
  rank,
  className,
}: {
  name: string;
  mastery: number;
  rank?: string | null;
  className?: string;
}) {
  const { t } = useTranslation();
  const rankLabel = rank ? t(`mastery.${rank.toLowerCase()}`, rank) : null;
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-[var(--text)]">{name}</span>
        <span className="text-xs text-[var(--muted)]">
          {rankLabel ? `${rankLabel} · ` : ""}
          {mastery}/100
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
        <div
          className="h-full rounded-full bg-[var(--accent)]"
          style={{ width: `${Math.min(100, Math.max(0, mastery))}%` }}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={mastery}
          aria-label={name}
        />
      </div>
    </div>
  );
}
