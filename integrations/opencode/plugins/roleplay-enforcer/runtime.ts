import { analyzeTurn, normalizeAgentName } from "./logic.js";

export interface EnforcerOptions {
  mode?: "remind" | "strict" | "off";
  maxRemindersPerSession?: number;
  cooldownMs?: number;
  toolPrefix?: string;
  agentName?: string;
  requestTimeoutMs?: number;
}

interface SessionState {
  reminders: number;
  lastRemindedMessageID?: string;
  lastReminderAt: number;
  active: boolean;
  agent?: string;
}

export interface EnforcerContext {
  options?: Record<string, unknown>;
  session: {
    context(input: { sessionID: string }): Promise<unknown>;
    prompt(input: {
      sessionID: string;
      text: string;
      delivery?: "steer" | "queue";
    }): Promise<unknown>;
    hook(
      name: "context",
      callback: (event: { sessionID?: string; agent?: unknown; system?: unknown }) => void,
    ): Promise<{ dispose(): void | Promise<void> }>;
  };
  event: {
    subscribe(options: { types: string[]; signal?: AbortSignal }): AsyncIterable<unknown>;
  };
  log?: {
    warn?: (message: string, error?: unknown) => void;
  };
}

export type EnforcerCleanup = () => void;

const REMINDER = `Roleplay persistence check: this turn appears to have changed campaign state, but no turn_commit call was recorded.
Call the roleplay MCP's turn_commit now with a 1-2 sentence summary and the state deltas from this turn, then continue. Do not repeat deltas that were already applied. If nothing actually changed, reply briefly that this turn was narrative-only.`;

const CONTEXT_ADDENDUM =
  "RoleplayMCP persistence: before finishing any turn where fiction changed, call turn_commit with a short summary and all state deltas. Do not duplicate deltas already applied through domain tools.";

const EVENT_TYPES = ["session.execution.succeeded", "session.idle"];
const DEFAULT_REQUEST_TIMEOUT_MS = 2_000;
const MAX_SESSIONS = 500;
const MAX_INSPECTED = 5_000;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readEventType(event: unknown): string | undefined {
  const type = asRecord(event)?.type;
  return typeof type === "string" ? type : undefined;
}

function readSessionID(event: unknown): string | undefined {
  const data = asRecord(asRecord(event)?.data);
  const sessionID = data?.sessionID;
  return typeof sessionID === "string" && sessionID.length > 0 ? sessionID : undefined;
}

function positiveNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function nonNegativeNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : fallback;
}

/**
 * Race a plugin call against a timeout so a stalled OpenCode request can never
 * block the event loop (or plugin setup) indefinitely.
 */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("roleplay-enforcer: aborted"));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`roleplay-enforcer: request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();

    const onAbort = (): void => {
      cleanup();
      reject(new Error("roleplay-enforcer: aborted"));
    };
    const cleanup = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error: unknown) => {
        cleanup();
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

export async function setupEnforcer(
  ctx: EnforcerContext,
  options: EnforcerOptions = {},
): Promise<EnforcerCleanup> {
  const merged: EnforcerOptions = { ...(ctx.options ?? {}), ...options };
  const mode = merged.mode === "strict" || merged.mode === "off" ? merged.mode : "remind";
  if (mode === "off") return () => undefined;

  const prefix =
    typeof merged.toolPrefix === "string" && merged.toolPrefix.length > 0
      ? merged.toolPrefix
      : "roleplay_";
  const maxReminders = positiveInteger(merged.maxRemindersPerSession, 6);
  const cooldownMs = nonNegativeNumber(merged.cooldownMs, 20_000);
  const expectedAgent = normalizeAgentName(merged.agentName);
  const requestTimeoutMs = positiveNumber(merged.requestTimeoutMs, DEFAULT_REQUEST_TIMEOUT_MS);

  const sessions = new Map<string, SessionState>();
  const inspected = new Set<string>();
  const controller = new AbortController();

  const warn = (message: string, error?: unknown): void => {
    try {
      ctx.log?.warn?.(message, error);
    } catch {
      // Logging must never break the plugin.
    }
  };

  const stateFor = (sessionID: string): SessionState => {
    let state = sessions.get(sessionID);
    if (!state) {
      while (sessions.size >= MAX_SESSIONS) {
        const oldest = sessions.keys().next().value;
        if (!oldest) break;
        sessions.delete(oldest);
      }
      state = { reminders: 0, lastReminderAt: 0, active: false };
      sessions.set(sessionID, state);
    }
    return state;
  };

  const inspect = async (sessionID: string, reason: string): Promise<void> => {
    const state = stateFor(sessionID);
    const now = Date.now();
    if (now - state.lastReminderAt < cooldownMs) return;

    const messages = await withTimeout(
      ctx.session.context({ sessionID }),
      requestTimeoutMs,
      controller.signal,
    );
    if (!Array.isArray(messages) || messages.length === 0) return;

    const analysis = analyzeTurn(messages, {
      prefix,
      mode: mode === "strict" ? "strict" : "remind",
      active: state.active,
      agentName: expectedAgent,
    });
    const assistantMessageID = analysis.assistantMessageID;
    if (!assistantMessageID) return;
    if (inspected.has(`${sessionID}:${assistantMessageID}:${reason}`)) return;
    while (inspected.size >= MAX_INSPECTED) {
      const oldest = inspected.values().next().value;
      if (!oldest) break;
      inspected.delete(oldest);
    }
    inspected.add(`${sessionID}:${assistantMessageID}:${reason}`);
    if (state.lastRemindedMessageID === assistantMessageID) return;

    // Reset the sticky roleplay state when the same session switches to a
    // Build/Plan/other agent; never nudge or inject roleplay context there.
    if (analysis.agent !== undefined && analysis.agent !== expectedAgent) {
      state.active = false;
      state.agent = undefined;
      state.reminders = 0;
      return;
    }

    if (!analysis.isRoleplay) return;
    state.active = true;
    if (analysis.agent) state.agent = analysis.agent;

    if (analysis.hasCommit) {
      state.reminders = 0;
      state.lastRemindedMessageID = undefined;
      return;
    }

    if (!analysis.dirty) return;
    if (state.reminders >= maxReminders) return;

    state.reminders += 1;
    state.lastReminderAt = now;
    state.lastRemindedMessageID = assistantMessageID;

    await withTimeout(
      ctx.session.prompt({ sessionID, text: REMINDER, delivery: "queue" }),
      requestTimeoutMs,
      controller.signal,
    );
  };

  let contextHook: { dispose(): void | Promise<void> } | undefined;
  try {
    contextHook = await withTimeout(
      ctx.session.hook("context", (event) => {
        try {
          const sessionID = event?.sessionID;
          if (typeof sessionID !== "string") return;
          const state = stateFor(sessionID);
          if (!state.active) return;
          const eventAgent =
            typeof event?.agent === "string" ? normalizeAgentName(event.agent) : undefined;
          if (eventAgent !== undefined && eventAgent !== expectedAgent) return;
          if (state.agent !== undefined && state.agent !== expectedAgent) return;
          const system = event?.system;
          if (!Array.isArray(system)) return;
          system.push({ type: "text", text: CONTEXT_ADDENDUM });
        } catch (error) {
          warn("roleplay-enforcer context hook failed", error);
        }
      }),
      requestTimeoutMs,
      controller.signal,
    );
  } catch (error) {
    warn("roleplay-enforcer could not register the context hook", error);
  }

  const loop = (async (): Promise<void> => {
    try {
      for await (const event of ctx.event.subscribe({
        types: EVENT_TYPES,
        signal: controller.signal,
      })) {
        if (controller.signal.aborted) break;
        const sessionID = readSessionID(event);
        if (!sessionID) continue;
        const reason = readEventType(event) ?? "unknown";
        try {
          await inspect(sessionID, reason);
        } catch (error) {
          if (!controller.signal.aborted) warn("roleplay-enforcer inspection failed", error);
        }
      }
    } catch (error) {
      if (!controller.signal.aborted) warn("roleplay-enforcer event loop stopped", error);
    }
  })();

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    controller.abort();
    sessions.clear();
    inspected.clear();
    if (contextHook) {
      try {
        void Promise.resolve(contextHook.dispose()).catch((error: unknown) => {
          warn("roleplay-enforcer context hook disposal failed", error);
        });
      } catch (error) {
        warn("roleplay-enforcer context hook disposal failed", error);
      }
    }
    void loop.catch(() => undefined);
  };
}
