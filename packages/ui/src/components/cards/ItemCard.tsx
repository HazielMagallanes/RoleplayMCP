import type { ItemView } from "@/lib/types";
import { useTranslation } from "react-i18next";
import { Package, User } from "lucide-react";
import { IconTile } from "@/components/IconTile";
import { ImageCredit } from "@/components/ImageCredit";
import { ImageUpload } from "@/components/ImageUpload";
import { TruncatedNotice } from "@/components/TruncatedNotice";
import { cn, rarityClasses } from "@/lib/format";

export function ItemCard({ item, campaign }: { item: ItemView; campaign: string }) {
  const { t } = useTranslation();
  return (
    <article className="card card-hover overflow-hidden">
      <div className="flex gap-4 p-4">
        <IconTile
          icon={item.icon}
          imageUrl={item.imageUrl}
          alt={t("items.iconAlt", { name: item.name })}
          className="h-20 w-20 shrink-0"
          emojiClassName="text-4xl"
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="font-display text-lg leading-tight">{item.name}</h2>
            <span className={cn("badge", rarityClasses(item.rarity))}>
              {t(`items.rarity.${item.rarity.toLowerCase()}`, item.rarity)}
            </span>
          </div>
          {item.type && (
            <p className="text-xs uppercase tracking-wider text-[var(--muted)]">{item.type}</p>
          )}
          {item.description && (
            <p className="line-clamp-3 text-sm leading-relaxed text-[var(--muted)]">
              {item.description}
            </p>
          )}
          {item.lore && (
            <p className="line-clamp-2 text-xs italic leading-relaxed text-[var(--muted)]">
              {item.lore}
            </p>
          )}
        </div>
      </div>
      <div className="space-y-3 border-t border-[var(--border)] px-4 py-3">
        {Object.keys(item.modifiers).length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(item.modifiers).map(([key, value]) => (
              <span key={key} className="badge">
                {key}: {String(value)}
              </span>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
          <Package className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("items.holders")}:</span>
          {item.holders.length === 0 ? (
            <span>{t("items.unheld")}</span>
          ) : (
            item.holders.map((holder) => (
              <span key={holder.characterId} className="badge">
                <User className="h-3 w-3" aria-hidden="true" />
                {holder.characterName}
                {holder.quantity > 1 ? ` ×${holder.quantity}` : ""}
                {holder.equipped ? ` · ${t("items.equipped")}` : ""}
              </span>
            ))
          )}
        </div>
        <ImageUpload
          campaign={campaign}
          entityType="item"
          entity={item.id}
          hasImage={Boolean(item.imageUrl)}
          compact
        />
        <ImageCredit attribution={item.imageAttribution} />
        <TruncatedNotice collections={item.truncated} />
      </div>
    </article>
  );
}
