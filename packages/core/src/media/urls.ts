export type MediaVariant = "full" | "card" | "thumb";

export function mediaUrl(
  mediaId: string | null | undefined,
  variant: MediaVariant = "card",
): string | null {
  return mediaId ? `/media/${mediaId}/${variant}` : null;
}
