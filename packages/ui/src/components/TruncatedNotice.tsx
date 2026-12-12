import { useTranslation } from "react-i18next";
import { cn } from "@/lib/format";

export function TruncatedNotice({
  collections,
  className,
}: {
  collections: string[] | undefined;
  className?: string;
}) {
  const { t } = useTranslation();
  if (!collections || collections.length === 0) return null;
  const labels = collections.map((collection) =>
    t(`common.collectionNames.${collection}`, { defaultValue: collection }),
  );
  return (
    <p
      role="status"
      className={cn(
        "rounded-lg border border-[var(--border)] bg-[var(--elevated)] px-3 py-2 text-xs text-[var(--muted)]",
        className,
      )}
    >
      {t("common.truncated", { collections: labels.join(", ") })}
    </p>
  );
}
