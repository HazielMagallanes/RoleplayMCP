import { useState } from "react";
import { cn, imageThumbSrcSet } from "@/lib/format";
import { mediaUrl } from "@/lib/backend";

interface IconTileProps {
  icon: string;
  imageUrl: string | null;
  alt: string;
  className?: string;
  emojiClassName?: string;
}

export function IconTile({ icon, imageUrl, alt, className, emojiClassName }: IconTileProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = imageUrl !== null && failedUrl === imageUrl;
  return (
    <div
      className={cn(
        "relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--elevated)]",
        className,
      )}
    >
      {imageUrl && !failed ? (
        <img
          src={mediaUrl(imageUrl)}
          srcSet={imageThumbSrcSet(imageUrl)}
          sizes="96px"
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailedUrl(imageUrl)}
          className="h-full w-full object-cover"
        />
      ) : (
        <>
          <div
            className="absolute inset-0 opacity-60"
            style={{
              background:
                "radial-gradient(circle at 30% 20%, color-mix(in srgb, var(--accent) 20%, transparent), transparent 65%)",
            }}
          />
          <span
            className={cn("relative z-10 text-5xl leading-none", emojiClassName)}
            role="img"
            aria-label={alt}
          >
            {icon}
          </span>
        </>
      )}
    </div>
  );
}
