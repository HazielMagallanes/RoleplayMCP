import { useId, useState } from "react";
import { cn, imageSrcSet } from "@/lib/format";
import { mediaUrl } from "@/lib/backend";

interface PortraitProps {
  name: string;
  imageUrl: string | null;
  placeholder: "pc_question" | "npc_mystery" | "none";
  alt: string;
  className?: string;
  imgClassName?: string;
}

function PlaceholderArt({
  name,
  variant,
  alt,
}: {
  name: string;
  variant: "pc_question" | "npc_mystery";
  alt: string;
}) {
  const isPc = variant === "pc_question";
  const gradientId = `hood-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <div
      role="img"
      aria-label={alt}
      className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[var(--elevated)]"
    >
      <div
        className="absolute inset-0 opacity-70"
        style={{
          background:
            "radial-gradient(circle at 50% 25%, color-mix(in srgb, var(--accent) 22%, transparent), transparent 55%)",
        }}
      />
      <svg
        viewBox="0 0 300 400"
        className="absolute inset-0 h-full w-full"
        aria-hidden="true"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--surface)" stopOpacity="0.05" />
          </linearGradient>
        </defs>
        <path
          d="M150 78c-34 0-58 26-58 62 0 25 11 44 28 55-30 12-52 39-58 77-4 24-6 59-6 128h188c0-69-2-104-6-128-6-38-28-65-58-77 17-11 28-30 28-55 0-36-24-62-58-62Z"
          fill={`url(#${gradientId})`}
          stroke="var(--border)"
          strokeWidth="1.5"
        />
        <path
          d="M112 126c10-16 26-25 38-25s28 9 38 25c-10 13-24 20-38 20s-28-7-38-20Z"
          fill="var(--bg)"
          opacity="0.55"
        />
      </svg>
      <div className="relative z-10 flex flex-col items-center gap-3 px-6 text-center">
        <span
          className="font-display text-6xl leading-none text-[var(--accent)] opacity-90"
          aria-hidden="true"
        >
          ?
        </span>
        {!isPc && (
          <span className="badge border-[color-mix(in_srgb,var(--accent)_35%,var(--border))] text-[var(--accent)]">
            {name.split(/\s+/)[0]}
          </span>
        )}
      </div>
    </div>
  );
}

export function Portrait({
  name,
  imageUrl,
  placeholder,
  alt,
  className,
  imgClassName,
}: PortraitProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = imageUrl !== null && failedUrl === imageUrl;
  if (imageUrl && !failed) {
    return (
      <img
        src={mediaUrl(imageUrl)}
        srcSet={imageSrcSet(imageUrl)}
        sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => setFailedUrl(imageUrl)}
        className={cn("h-full w-full object-cover", imgClassName, className)}
      />
    );
  }
  if (placeholder === "none") {
    return (
      <div
        role="img"
        aria-label={alt}
        className={cn(
          "flex h-full w-full items-center justify-center bg-[var(--elevated)] text-[var(--muted)]",
          className,
        )}
      >
        <span className="text-4xl" aria-hidden="true">
          ?
        </span>
      </div>
    );
  }
  return (
    <div className={cn("h-full w-full", className)}>
      <PlaceholderArt name={name} variant={placeholder} alt={alt} />
    </div>
  );
}
