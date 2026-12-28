import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, CircleDashed, MessageSquare, Send, Square, XCircle } from "lucide-react";
import { CHAT_MESSAGE_MAX_LENGTH, type ChatState, type ChatTool } from "@roleplay/contracts";
import { useCampaign } from "@/components/CampaignLayout";
import { ChatFormCard } from "@/components/ChatFormCard";
import { ChatSessionPicker } from "@/components/ChatSessionPicker";
import { Markdown } from "@/components/Markdown";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState, ErrorState, PageLoading } from "@/components/States";
import {
  cancelChatForm,
  getChatState,
  interruptChat,
  linkChatSession,
  replyChatForm,
  replyChatPermission,
  sendChatMessage,
  type ChatFormAnswer,
  type ChatPermissionDecision,
  type ChatSessionLinkInput,
} from "@/lib/api";
import { getDesktopConfig } from "@/lib/backend";
import { openChatEventStream } from "@/lib/chat-stream";
import {
  applyChatEvent,
  chatViewState,
  mergeChatSnapshot,
  type ChatViewState,
} from "@/lib/chat-state";
import { cn } from "@/lib/format";

const RECONNECT_DELAY_MS = 2_000;
const REPLY_POLL_INTERVAL_MS = 1_000;
const REPLY_POLL_TIMEOUT_MS = 5 * 60_000;

const EMPTY_CHAT_VIEW: ChatViewState = {
  session: null,
  messages: [],
  permissions: [],
  forms: [],
  running: false,
  truncated: [],
  liveTools: [],
};

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function ToolActivity({ tools }: { tools: ChatTool[] }) {
  const { t } = useTranslation();
  return (
    <ul aria-label={t("chat.toolActivity")} className="mt-3 space-y-1.5">
      {tools.map((tool) => (
        <li
          key={tool.id}
          className="flex items-center gap-2 text-xs text-[var(--muted)]"
          data-status={tool.status}
        >
          {tool.status === "completed" ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          ) : tool.status === "failed" ? (
            <XCircle className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
          ) : (
            <CircleDashed
              className="h-3.5 w-3.5 animate-spin text-[var(--accent)]"
              aria-hidden="true"
            />
          )}
          <span className="font-mono text-[var(--text)]">{tool.name}</span>
          <span>{t(`chat.toolStatus.${tool.status}`)}</span>
        </li>
      ))}
    </ul>
  );
}

export function ChatPage() {
  const { campaign: slug } = useCampaign();
  const { t } = useTranslation();
  const desktop = getDesktopConfig() !== undefined;
  const [state, setState] = useState<ChatViewState>(EMPTY_CHAT_VIEW);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [changingSession, setChangingSession] = useState(false);
  const [streamKey, setStreamKey] = useState(0);
  const [awaitingReply, setAwaitingReply] = useState(false);
  const replyBaselineRef = useRef<Set<string>>(new Set());
  const replyStartedAtRef = useRef(0);
  const sawRunningRef = useRef(false);

  useEffect(() => {
    if (!desktop) return;
    let cancelled = false;
    const controller = new AbortController();

    const refresh = async (reportError: boolean): Promise<ChatState | null> => {
      try {
        const snapshot = await getChatState(slug);
        if (!cancelled) {
          setState(chatViewState(snapshot));
          setLoadError(null);
        }
        return snapshot;
      } catch (error) {
        if (!cancelled && reportError) setLoadError(error);
        return null;
      }
    };

    const stream = async () => {
      const snapshot = await refresh(true);
      if (cancelled) return;
      setLoading(false);
      if (!snapshot || !snapshot.session) return;
      while (!cancelled) {
        try {
          await openChatEventStream(slug, controller.signal, (event) => {
            if (cancelled) return;
            if (event.type === "status") {
              if (event.running) sawRunningRef.current = true;
              else setAwaitingReply(false);
            }
            setState((current) => applyChatEvent(current, event));
            if (event.type === "status" && !event.running) void refresh(false);
          });
        } catch {
          if (cancelled) return;
        }
        if (cancelled) return;
        await wait(RECONNECT_DELAY_MS);
        if (cancelled) return;
        await refresh(false);
      }
    };
    void stream();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [slug, desktop, reloadKey, streamKey]);

  const hasSession = state.session !== null;

  useEffect(() => {
    if (!desktop || !hasSession || !awaitingReply) return;
    let cancelled = false;
    let timer = 0;
    const poll = async () => {
      if (Date.now() - replyStartedAtRef.current >= REPLY_POLL_TIMEOUT_MS) {
        setAwaitingReply(false);
        setState((current) => ({ ...current, running: false }));
        return;
      }
      try {
        const snapshot = await getChatState(slug);
        if (cancelled) return;
        if (snapshot.running) sawRunningRef.current = true;
        const hasNewAssistant = snapshot.messages.some(
          (message) => message.role === "assistant" && !replyBaselineRef.current.has(message.id),
        );
        const finished = !snapshot.running && (sawRunningRef.current || hasNewAssistant);
        setState((current) => {
          const merged = mergeChatSnapshot(current, snapshot);
          return !finished && !snapshot.running ? { ...merged, running: true } : merged;
        });
        if (finished) {
          setAwaitingReply(false);
          return;
        }
      } catch {
        // Keep polling; the SSE stream may still deliver the reply.
      }
      if (cancelled) return;
      timer = window.setTimeout(() => void poll(), REPLY_POLL_INTERVAL_MS);
    };
    timer = window.setTimeout(() => void poll(), REPLY_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [slug, desktop, awaitingReply, hasSession]);

  const runAction = async (action: () => Promise<void>): Promise<boolean> => {
    if (pending) return false;
    setPending(true);
    setActionError(null);
    try {
      await action();
      return true;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("chat.actionFailed"));
      return false;
    } finally {
      setPending(false);
    }
  };

  const handleSend = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (text === "" || pending || state.running) return;
    const baseline = new Set(
      state.messages
        .filter((message) => !message.id.startsWith("pending:"))
        .map((message) => message.id),
    );
    void runAction(async () => {
      const result = await sendChatMessage(slug, text);
      replyBaselineRef.current = baseline;
      replyStartedAtRef.current = Date.now();
      sawRunningRef.current = false;
      setDraft("");
      setAwaitingReply(true);
      setState((current) => ({
        ...current,
        running: true,
        messages: [
          ...current.messages,
          {
            id: `pending:${result.messageId}`,
            role: "user",
            text,
            createdAt: result.createdAt,
          },
        ],
      }));
    });
  };

  const retryLoad = () => {
    setLoading(true);
    setLoadError(null);
    setReloadKey((value) => value + 1);
  };

  const handleInterrupt = async () => {
    await runAction(async () => {
      await interruptChat(slug);
      setAwaitingReply(false);
      setState((current) => ({ ...current, running: false }));
    });
  };

  const handlePermission = async (permissionId: string, decision: ChatPermissionDecision) => {
    await runAction(async () => {
      await replyChatPermission(slug, permissionId, decision);
      setState((current) => ({
        ...current,
        permissions: current.permissions.filter((entry) => entry.id !== permissionId),
      }));
    });
  };

  const handleFormSubmit = async (formId: string, answer: ChatFormAnswer) => {
    await runAction(async () => {
      await replyChatForm(slug, formId, answer);
      setState((current) => ({
        ...current,
        forms: current.forms.filter((entry) => entry.id !== formId),
      }));
    });
  };

  const handleLinkSession = async (input: ChatSessionLinkInput) => {
    await runAction(async () => {
      const linked = await linkChatSession(slug, input);
      setState(chatViewState(linked));
      setChangingSession(false);
      setStreamKey((value) => value + 1);
    });
  };

  const handleFormCancel = async (formId: string) => {
    await runAction(async () => {
      await cancelChatForm(slug, formId);
      setState((current) => ({
        ...current,
        forms: current.forms.filter((entry) => entry.id !== formId),
      }));
    });
  };

  const hasPending = state.permissions.length > 0 || state.forms.length > 0;

  return (
    <div>
      <PageHeader
        eyebrow={t("app.subtitle")}
        title={t("chat.title")}
        subtitle={t("chat.subtitle")}
      />
      {!desktop ? (
        <EmptyState
          title={t("chat.desktopOnlyTitle")}
          body={t("chat.desktopOnlyBody")}
          icon={<MessageSquare className="h-9 w-9" />}
        />
      ) : loading ? (
        <PageLoading />
      ) : loadError !== null ? (
        <ErrorState error={loadError} onRetry={retryLoad} />
      ) : (
        <>
          {actionError && (
            <div
              role="alert"
              className="mb-5 rounded-lg border border-red-400/30 bg-red-500/10 p-3 text-sm text-[var(--text)]"
            >
              {actionError}
            </div>
          )}
          {state.session === null ? (
            <div className="max-w-3xl space-y-5">
              <div>
                <h2 className="font-display text-2xl">{t("chat.linkTitle")}</h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">
                  {t("chat.linkBody")}
                </p>
              </div>
              <ChatSessionPicker
                campaign={slug}
                currentSessionId={null}
                busy={pending}
                onChoose={(sessionId) => void handleLinkSession({ mode: "existing", sessionId })}
                onStartNew={() => void handleLinkSession({ mode: "new" })}
              />
            </div>
          ) : (
            <>
              <div className="panel mb-5 flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-[0.65rem] uppercase tracking-[0.18em] text-[var(--muted)]">
                    {t("chat.sessionBar")}
                  </p>
                  <p className="truncate font-medium">
                    {state.session.title ?? t("chat.picker.untitled")}
                  </p>
                  <p className="truncate text-xs text-[var(--muted)]">
                    {t("chat.sessionMeta", {
                      agent: state.session.agent ?? t("chat.picker.unknown"),
                      model: state.session.model
                        ? `${state.session.model.providerID}/${state.session.model.id}`
                        : t("chat.picker.unknown"),
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn"
                  disabled={pending || state.running}
                  onClick={() => setChangingSession(true)}
                >
                  {t("chat.changeSession")}
                </button>
              </div>
              {changingSession && (
                <div className="mb-6 space-y-3">
                  <p className="text-sm text-[var(--muted)]">{t("chat.changeConfirm")}</p>
                  <ChatSessionPicker
                    campaign={slug}
                    currentSessionId={state.session.id}
                    busy={pending}
                    onChoose={(sessionId) =>
                      void handleLinkSession({ mode: "existing", sessionId })
                    }
                    onStartNew={() => void handleLinkSession({ mode: "new" })}
                    onCancel={() => setChangingSession(false)}
                  />
                </div>
              )}
              <div className={cn("grid gap-6", hasPending && "xl:grid-cols-[minmax(0,1fr)_24rem]")}>
                <section className="min-w-0 space-y-4" aria-label={t("chat.conversation")}>
                  <form
                    className="panel space-y-3 p-4"
                    onSubmit={handleSend}
                    aria-label={t("chat.composer")}
                  >
                    <label htmlFor="chat-message" className="block text-sm">
                      {t("chat.messageLabel")}
                    </label>
                    <textarea
                      id="chat-message"
                      className="input min-h-24 resize-y"
                      rows={3}
                      maxLength={CHAT_MESSAGE_MAX_LENGTH}
                      value={draft}
                      placeholder={t("chat.messagePlaceholder")}
                      onChange={(event) => setDraft(event.target.value)}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={pending || state.running || draft.trim() === ""}
                      >
                        <Send className="h-4 w-4" aria-hidden="true" />
                        {t("chat.send")}
                      </button>
                      {state.running && (
                        <button
                          type="button"
                          className="btn"
                          disabled={pending}
                          onClick={() => void handleInterrupt()}
                        >
                          <Square className="h-4 w-4" aria-hidden="true" />
                          {t("chat.stop")}
                        </button>
                      )}
                    </div>
                  </form>
                  {state.running && (
                    <p role="status" className="text-sm text-[var(--accent)]">
                      {t("chat.thinking")}
                    </p>
                  )}
                  {state.liveTools.length > 0 && (
                    <div role="status" aria-live="polite" className="panel p-4">
                      <h2 className="text-xs uppercase tracking-[0.18em] text-[var(--muted)]">
                        {t("chat.activity")}
                      </h2>
                      <ToolActivity tools={state.liveTools} />
                    </div>
                  )}
                  {state.truncated.includes("messages") && (
                    <p className="text-xs text-[var(--muted)]">{t("chat.historyTruncated")}</p>
                  )}
                  {state.messages.length === 0 ? (
                    <EmptyState
                      title={t("chat.emptyTitle")}
                      body={t("chat.emptyBody")}
                      icon={<MessageSquare className="h-9 w-9" />}
                    />
                  ) : (
                    <div className="space-y-4">
                      {[...state.messages].reverse().map((message) => (
                        <article
                          key={message.id}
                          className={cn(
                            "panel p-4",
                            message.role === "user" ? "border-[var(--accent)]/40" : "",
                          )}
                          aria-label={message.role === "user" ? t("chat.you") : t("chat.agent")}
                        >
                          <p className="mb-2 text-[0.65rem] uppercase tracking-[0.18em] text-[var(--muted)]">
                            {message.role === "user" ? t("chat.you") : t("chat.agent")}
                          </p>
                          {message.role === "assistant" ? (
                            <Markdown>{message.text}</Markdown>
                          ) : (
                            <p className="whitespace-pre-wrap text-sm leading-relaxed">
                              {message.text}
                            </p>
                          )}
                          {message.tools && message.tools.length > 0 && (
                            <ToolActivity tools={message.tools} />
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                </section>

                {hasPending && (
                  <aside className="space-y-4" aria-label={t("chat.pending")}>
                    {state.permissions.length > 0 && (
                      <section className="space-y-3" aria-label={t("chat.permissions")}>
                        <h2 className="font-display text-xl">{t("chat.permissions")}</h2>
                        {state.permissions.map((permission) => (
                          <article key={permission.id} className="card space-y-3 p-4">
                            <p className="text-sm">{t("chat.permissionPrompt")}</p>
                            <code className="block break-all text-xs text-[var(--accent)]">
                              {permission.action}
                            </code>
                            {permission.resources.length > 0 && (
                              <p className="break-all text-xs text-[var(--muted)]">
                                {t("chat.permissionResources")}: {permission.resources.join(", ")}
                              </p>
                            )}
                            {permission.message && (
                              <p className="text-xs text-[var(--muted)]">{permission.message}</p>
                            )}
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={pending}
                                onClick={() => void handlePermission(permission.id, "once")}
                              >
                                {t("chat.permissionAllowOnce")}
                              </button>
                              <button
                                type="button"
                                className="btn"
                                disabled={pending}
                                onClick={() => void handlePermission(permission.id, "always")}
                              >
                                {t("chat.permissionAllowAlways")}
                              </button>
                              <button
                                type="button"
                                className="btn"
                                disabled={pending}
                                onClick={() => void handlePermission(permission.id, "reject")}
                              >
                                {t("chat.permissionReject")}
                              </button>
                            </div>
                          </article>
                        ))}
                      </section>
                    )}
                    {state.forms.length > 0 && (
                      <section className="space-y-3" aria-label={t("chat.questions")}>
                        <h2 className="font-display text-xl">{t("chat.questions")}</h2>
                        {state.forms.map((form) => (
                          <ChatFormCard
                            key={form.id}
                            form={form}
                            busy={pending}
                            onSubmit={(answer) => void handleFormSubmit(form.id, answer)}
                            onCancel={() => void handleFormCancel(form.id)}
                          />
                        ))}
                      </section>
                    )}
                  </aside>
                )}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
