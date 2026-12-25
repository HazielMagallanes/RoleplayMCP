import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { backendUrl } from "./backend.js";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatDate(value: string | null | undefined, locale: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function relationshipTone(affinity: number | null | undefined): string {
  const value = affinity ?? 0;
  if (value <= -40) return "hostile";
  if (value < -10) return "cold";
  if (value <= 10) return "neutral";
  if (value <= 40) return "warm";
  return "trusted";
}

export function relationshipColor(affinity: number | null | undefined): string {
  const value = affinity ?? 0;
  if (value <= -40) return "text-[var(--text)] border-red-400/30 bg-red-500/10";
  if (value < -10) return "text-[var(--text)] border-orange-400/30 bg-orange-500/10";
  if (value <= 10) return "text-[var(--text)] border-stone-400/20 bg-stone-500/10";
  if (value <= 40) return "text-[var(--text)] border-emerald-400/30 bg-emerald-500/10";
  return "text-[var(--text)] border-sky-400/30 bg-sky-500/10";
}

export function rarityClasses(rarity: string): string {
  switch (rarity.toLowerCase()) {
    case "uncommon":
      return "text-[var(--text)] border-emerald-400/30";
    case "rare":
      return "text-[var(--text)] border-sky-400/30";
    case "epic":
      return "text-[var(--text)] border-violet-400/30";
    case "legendary":
      return "text-[var(--text)] border-amber-400/40";
    case "unique":
      return "text-[var(--text)] border-rose-400/30";
    default:
      return "text-[var(--text)] border-stone-400/20";
  }
}

export function statusDot(status: string): string {
  switch (status.toLowerCase()) {
    case "alive":
    case "active":
      return "bg-emerald-400";
    case "dead":
    case "destroyed":
      return "bg-red-400";
    case "missing":
    case "hidden":
      return "bg-amber-400";
    case "former":
    case "disbanded":
      return "bg-stone-400";
    default:
      return "bg-sky-400";
  }
}

export function formatWorldDate(
  year: number | null | undefined,
  label: string | null | undefined,
  timeOfDay: string | null | undefined,
  undated: string,
  yearLabel = "Year",
): string {
  const parts = [label ?? undated];
  if (year !== null && year !== undefined) parts.push(`${yearLabel} ${year}`);
  if (timeOfDay) parts.push(timeOfDay);
  return parts.join(" · ");
}

export function imageSrcSet(imageUrl: string | null): string | undefined {
  if (!imageUrl) return undefined;
  const base = imageUrl.replace(/\/card$/, "");
  if (base === imageUrl) return undefined;
  const resolved = backendUrl(base);
  return `${resolved}/card 1x, ${resolved}/full 2x`;
}

export function imageThumbSrcSet(imageUrl: string | null): string | undefined {
  if (!imageUrl) return undefined;
  const base = imageUrl.replace(/\/card$/, "");
  if (base === imageUrl) return undefined;
  const resolved = backendUrl(base);
  return `${resolved}/thumb 1x, ${resolved}/card 2x`;
}
