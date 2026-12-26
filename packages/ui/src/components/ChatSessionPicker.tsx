import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CHAT_SESSION_PAGE_DEFAULT_LIMIT } from "@roleplay/contracts";
import { EmptyState, ErrorState } from "@/components/States";
import { listChatSessions, type ChatSessionCandidate } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useDebouncedValue } from "@/lib/hooks";

export interface ChatSessionPickerProps {
  campaign: string;
  currentSessionId: string | null;
  busy: boolean;
  onChoose: (sessionId: string) => void;
  onStartNew: () => void;
  onCancel?: () => void;
}

function sessionTitle(session: ChatSessionCandidate, untitled: string): string {
  return session.title ?? untitled;
}

function timestampLabel(timestamp: number, locale: string): string {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? "—" : formatDate(date.toISOString(), locale);
}

export function ChatSessionPicker({
  campaign,
  currentSessionId,
  busy,
  onChoose,
  onStartNew,
  onCancel,
}: ChatSessionPickerProps) {
  const { t, i18n } = useTranslation();
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search);
  const sessionsQuery = useInfiniteQuery({
    queryKey: ["chat-sessions", campaign, debouncedSearch],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      listChatSessions(campaign, {
        limit: CHAT_SESSION_PAGE_DEFAULT_LIMIT,
        ...(debouncedSearch ? { q: debouncedSearch } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const sessions = sessionsQuery.data?.pages.flatMap((page) => page.sessions) ?? [];
  const untitled = t("chat.picker.untitled");

  return (
    <section className="panel space-y-4 p-5" aria-label={t("chat.picker.title")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl">{t("chat.picker.title")}</h2>
          <p className="mt-1 max-w-2xl text-sm text-[var(--muted)]">{t("chat.picker.hint")}</p>
        </div>
        {onCancel && (
          <button type="button" className="btn" disabled={busy} onClick={onCancel}>
            {t("chat.picker.cancel")}
          </button>
        )}
      </div>

      <p className="rounded-lg border border-[var(--border)] bg-[color-mix(in_srgb,var(--elevated)_60%,transparent)] p-3 text-xs leading-relaxed text-[var(--muted)]">
        {t("chat.picker.notice")}
      </p>

      <div>
        <label htmlFor="chat-session-search" className="block text-sm">
          {t("chat.picker.searchLabel")}
        </label>
        <input
          id="chat-session-search"
          type="search"
          className="input mt-1"
          value={search}
          placeholder={t("chat.picker.searchPlaceholder")}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      {sessionsQuery.isLoading ? (
        <p role="status" className="text-sm text-[var(--muted)]">
          {t("common.loading")}
        </p>
      ) : sessionsQuery.isError ? (
        <ErrorState error={sessionsQuery.error} onRetry={() => void sessionsQuery.refetch()} />
      ) : sessions.length === 0 ? (
        <EmptyState title={t("chat.picker.emptyTitle")} body={t("chat.picker.emptyBody")} />
      ) : (
        <div className="space-y-3">
          <ul aria-label={t("chat.picker.listLabel")} className="space-y-2">
            {sessions.map((session) => {
              const title = sessionTitle(session, untitled);
              const isCurrent = session.id === currentSessionId;
              const otherCampaign = session.id === currentSessionId ? null : session.linkedCampaign;
              const disabled = busy || isCurrent || otherCampaign !== null;
              return (
                <li key={session.id} className="card space-y-2 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-medium">{title}</p>
                      <p className="break-all font-mono text-xs text-[var(--muted)]">
                        {session.id}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {isCurrent && (
                        <span className="badge badge-accent">{t("chat.picker.current")}</span>
                      )}
                      {otherCampaign && (
                        <span className="badge">
                          {t("chat.picker.linkedTo", {
                            campaign: otherCampaign.name,
                          })}
                        </span>
                      )}
                      {session.running && <span className="badge">{t("chat.picker.running")}</span>}
                    </div>
                  </div>
                  <p className="break-words text-xs text-[var(--muted)]">
                    {t("chat.picker.meta", {
                      agent: session.agent ?? t("chat.picker.unknown"),
                      model: session.model
                        ? `${session.model.providerID}/${session.model.id}`
                        : t("chat.picker.unknown"),
                      directory: session.directory ?? t("chat.picker.unknown"),
                    })}
                  </p>
                  <p className="text-xs text-[var(--muted)]">
                    {t("chat.picker.updated", {
                      date: timestampLabel(session.updatedAt, i18n.language),
                    })}
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={disabled}
                    aria-label={t("chat.picker.trackNamed", { title })}
                    onClick={() => onChoose(session.id)}
                  >
                    {t("chat.picker.track")}
                  </button>
                </li>
              );
            })}
          </ul>
          {sessionsQuery.hasNextPage && (
            <button
              type="button"
              className="btn"
              disabled={sessionsQuery.isFetchingNextPage || busy}
              onClick={() => void sessionsQuery.fetchNextPage()}
            >
              {sessionsQuery.isFetchingNextPage ? t("common.loading") : t("chat.picker.loadMore")}
            </button>
          )}
        </div>
      )}

      <div className="border-t border-[var(--border)] pt-4">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="btn" disabled={busy} onClick={onStartNew}>
            {t("chat.picker.startNew")}
          </button>
          <p className="max-w-xl text-xs text-[var(--muted)]">{t("chat.picker.startNewHint")}</p>
        </div>
      </div>
    </section>
  );
}
