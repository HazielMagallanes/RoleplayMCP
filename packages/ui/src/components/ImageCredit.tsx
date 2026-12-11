import { useTranslation } from "react-i18next";
import type { ImageAttribution } from "@/lib/types";
import { cn } from "@/lib/format";

export function ImageCredit({
  attribution,
  className,
}: {
  attribution: ImageAttribution | null;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!attribution) return null;
  const href = attribution.sourcePage ?? attribution.sourceUrl;
  if (!href && !attribution.credit) return null;
  return (
    <p
      className={cn("flex flex-wrap items-center gap-1 text-[11px] text-[var(--muted)]", className)}
    >
      {attribution.credit && <span>{attribution.credit}</span>}
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:text-[var(--accent)]"
        >
          {t("common.imageSource")}
        </a>
      )}
    </p>
  );
}
