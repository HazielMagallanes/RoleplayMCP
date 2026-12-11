import type { CharacterSummary } from "@roleplay/contracts";
import { useTranslation } from "react-i18next";
import { Handshake } from "lucide-react";
import { cn, relationshipColor, relationshipTone } from "@/lib/format";

export function RelationshipChip({
  relationship,
  compact = false,
}: {
  relationship: CharacterSummary["relationship"];
  compact?: boolean;
}) {
  const { t } = useTranslation();
  if (!relationship) return null;
  const tone = relationshipTone(relationship.affinity);
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px]",
        relationshipColor(relationship.affinity),
      )}
      title={`${t("relationship.affinity")} ${relationship.affinity}, ${t("relationship.trust")} ${relationship.trust}`}
    >
      <Handshake className="h-3 w-3" aria-hidden="true" />
      <span>{t(`relationship.${tone}`)}</span>
      {!compact && <span className="opacity-70">· {relationship.kind}</span>}
    </span>
  );
}
