import type { CharacterStat } from "@roleplay/contracts";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/format";

function percentFor(stat: CharacterStat): number | null {
  if (stat.maxValue === null) return null;
  const min = BigInt(stat.minValue);
  const max = BigInt(stat.maxValue);
  const range = max - min;
  if (range <= 0n) return null;
  const offset = BigInt(stat.value) - min;
  if (offset <= 0n) return 0;
  if (offset >= range) return 100;
  return Number((offset * 10_000n) / range) / 100;
}

export function StatBar({ stat, className }: { stat: CharacterStat; className?: string }) {
  const min = stat.minValue;
  const max = stat.maxValue;
  const percent = percentFor(stat);
  const valueText = max === null ? stat.value : `${stat.value} / ${max}`;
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
            aria-valuemin={Number(min)}
            aria-valuemax={Number(max!)}
            aria-valuenow={Number(stat.value)}
            aria-valuetext={valueText}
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
