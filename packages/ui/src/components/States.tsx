import type { ReactNode } from "react";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

export function PageLoading() {
  const { t } = useTranslation();
  return (
    <div
      className="space-y-6"
      role="status"
      aria-busy="true"
      aria-label={t("common.loading")}
      aria-live="polite"
    >
      <div className="skeleton h-48 w-full" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="skeleton h-64 w-full" />
        ))}
      </div>
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="card mx-auto max-w-xl p-8 text-center">
      <AlertTriangle className="mx-auto mb-4 h-8 w-8 text-amber-300" aria-hidden="true" />
      <h2 className="font-display text-xl">{t("common.error")}</h2>
      <p className="mt-2 text-sm text-[var(--muted)]">
        {error instanceof Error ? error.message : t("common.error")}
      </p>
      {onRetry && (
        <button type="button" className="btn mt-5" onClick={onRetry}>
          <RefreshCw className="h-4 w-4" />
          {t("common.retry")}
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  icon,
}: {
  title: string;
  body?: string;
  icon?: ReactNode;
}) {
  return (
    <div className="panel flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 text-[var(--muted)]" aria-hidden="true">
        {icon ?? <Inbox className="h-8 w-8" />}
      </div>
      <h2 className="font-display text-lg text-[var(--text)]">{title}</h2>
      {body && <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--muted)]">{body}</p>}
    </div>
  );
}
