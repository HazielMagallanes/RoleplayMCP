import { useState } from "react";
import type { ItemView } from "@/lib/types";
import { useTranslation } from "react-i18next";
import { ChevronRight, Package, User } from "lucide-react";
import { DetailsDialog } from "@/components/DetailsDialog";
import { IconTile } from "@/components/IconTile";
import { ImageCredit } from "@/components/ImageCredit";
import { ImageUpload } from "@/components/ImageUpload";
import { TruncatedNotice } from "@/components/TruncatedNotice";
import { cn, rarityClasses } from "@/lib/format";

export function ItemCard({ item, campaign }: { item: ItemView; campaign: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const rarity = t(`items.rarity.${item.rarity.toLowerCase()}`, item.rarity);
  const modifiers = Object.entries(item.modifiers);

  return (
    <>
      <article className="card card-hover group relative overflow-hidden">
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
              <h2 className="font-display text-lg leading-tight">
                <button
                  type="button"
                  className="cursor-pointer text-left after:absolute after:inset-0 after:content-['']"
                  aria-label={t("common.openDetails", { name: item.name })}
                  aria-haspopup="dialog"
                  onClick={() => setOpen(true)}
                >
                  {item.name}
                </button>
              </h2>
              <span className="flex items-center gap-1.5">
                <span className={cn("badge", rarityClasses(item.rarity))}>{rarity}</span>
                <ChevronRight
                  className="h-4 w-4 text-[var(--muted)] transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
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
          {modifiers.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {modifiers.map(([key, value]) => (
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
            className="relative z-10"
          />
          <ImageCredit attribution={item.imageAttribution} className="relative z-10" />
          <TruncatedNotice collections={item.truncated} />
        </div>
      </article>
      {open && (
        <DetailsDialog title={item.name} onClose={() => setOpen(false)}>
          <div className="space-y-4">
            <div className="flex gap-4">
              <IconTile
                icon={item.icon}
                imageUrl={item.imageUrl}
                alt={t("items.iconAlt", { name: item.name })}
                className="h-24 w-24 shrink-0"
                emojiClassName="text-5xl"
              />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("badge", rarityClasses(item.rarity))}>{rarity}</span>
                  {item.type && (
                    <span className="text-xs uppercase tracking-wider text-[var(--muted)]">
                      {item.type}
                    </span>
                  )}
                </div>
                {item.description && (
                  <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--text)]">
                    {item.description}
                  </p>
                )}
              </div>
            </div>
            {item.lore && (
              <section className="space-y-1">
                <h3 className="text-xs uppercase tracking-wider text-[var(--muted)]">
                  {t("items.lore")}
                </h3>
                <p className="whitespace-pre-line text-sm italic leading-relaxed text-[var(--muted)]">
                  {item.lore}
                </p>
              </section>
            )}
            {modifiers.length > 0 && (
              <section className="space-y-1.5">
                <h3 className="text-xs uppercase tracking-wider text-[var(--muted)]">
                  {t("items.modifiers")}
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {modifiers.map(([key, value]) => (
                    <span key={key} className="badge">
                      {key}: {String(value)}
                    </span>
                  ))}
                </div>
              </section>
            )}
            <section className="space-y-1.5 border-t border-[var(--border)] pt-3">
              <h3 className="text-xs uppercase tracking-wider text-[var(--muted)]">
                {t("items.holders")}
              </h3>
              {item.holders.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">{t("items.unheld")}</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {item.holders.map((holder) => (
                    <span key={holder.characterId} className="badge">
                      <User className="h-3 w-3" aria-hidden="true" />
                      {holder.characterName}
                      {holder.quantity > 1 ? ` ×${holder.quantity}` : ""}
                      {holder.equipped ? ` · ${t("items.equipped")}` : ""}
                    </span>
                  ))}
                </div>
              )}
            </section>
            <TruncatedNotice collections={item.truncated} />
          </div>
        </DetailsDialog>
      )}
    </>
  );
}
