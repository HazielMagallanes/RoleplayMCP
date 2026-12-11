import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        {eyebrow && (
          <p className="mb-1 text-[0.7rem] uppercase tracking-[0.22em] text-[var(--accent)]">
            {eyebrow}
          </p>
        )}
        <h1 className="font-display text-3xl text-[var(--text)] md:text-4xl">{title}</h1>
        {subtitle && (
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--muted)]">{subtitle}</p>
        )}
      </div>
      {action}
    </header>
  );
}
