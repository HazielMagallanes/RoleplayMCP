import type { WorldSection } from "@roleplay/contracts";
import { useTranslation } from "react-i18next";
import { Markdown } from "@/components/Markdown";
import { formatDate } from "@/lib/format";

export function WorldSectionCard({ section }: { section: WorldSection }) {
  const { t, i18n } = useTranslation();
  return (
    <article className="card p-5">
      <div className="mb-3 flex items-center gap-2">
        {section.icon && (
          <span className="text-xl" aria-hidden="true">
            {section.icon}
          </span>
        )}
        <h2 className="font-display text-lg">{section.title}</h2>
      </div>
      <Markdown className="text-sm">{section.content}</Markdown>
      <p className="mt-4 text-[11px] uppercase tracking-wider text-[var(--muted)]">
        {t("world.updated", { date: formatDate(section.updatedAt, i18n.language) })}
      </p>
    </article>
  );
}
