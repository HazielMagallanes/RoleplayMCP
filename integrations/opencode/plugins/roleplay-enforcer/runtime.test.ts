import { describe, expect, it } from "vitest";
import { setupEnforcer, type EnforcerContext } from "./runtime.js";

async function waitFor(predicate: () => boolean, timeoutMs = 1000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("condition timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function streamOf(events: unknown[], signal?: AbortSignal): AsyncIterable<unknown> {
  return {
    async *[Symbol.asyncIterator]() {
      for (const event of events) yield event;
      if (signal?.aborted) return;
      await new Promise<void>((resolve) => {
        signal?.addEventListener("abort", () => resolve(), { once: true });
      });
    },
  };
}

function messages() {
  return [
    { info: { id: "u1", role: "user" }, parts: [{ type: "text", text: "I bribe the guard" }] },
    {
      info: { id: "a1", role: "assistant" },
      parts: [
        {
          type: "tool",
          name: "roleplay_stats_adjust",
          state: { input: { character: "Kael" } },
        },
      ],
    },
  ];
}

function mockContext(
  options: {
    subscribe?: (input: { types: string[]; signal?: AbortSignal }) => AsyncIterable<unknown>;
    context?: (input: { sessionID: string }) => Promise<unknown>;
    prompt?: (input: { sessionID: string; text: string; delivery?: string }) => Promise<unknown>;
    hook?: (
      name: "context",
      callback: (event: { sessionID?: string; system?: unknown }) => void,
    ) => Promise<{ dispose(): void }>;
  } = {},
): {
  ctx: EnforcerContext;
  prompts: string[];
  hooks: Array<(event: { sessionID?: string; system?: unknown }) => void>;
} {
  const prompts: string[] = [];
  const hooks: Array<(event: { sessionID?: string; system?: unknown }) => void> = [];
  const ctx: EnforcerContext = {
    session: {
      context: options.context ?? (async () => messages()),
      prompt:
        options.prompt ??
        (async (input) => {
          prompts.push(input.text);
        }),
      hook:
        options.hook ??
        (async (_name, callback) => {
          hooks.push(callback);
          return { dispose: () => undefined };
        }),
    },
    event: {
      subscribe: options.subscribe ?? ((input) => streamOf([], input.signal)),
    },
    log: { warn: () => undefined },
  };
  return { ctx, prompts, hooks };
}

describe("roleplay enforcer runtime", () => {
  it("returns from setup without waiting for the event stream", async () => {
    const { ctx } = mockContext({
      subscribe: (input) => streamOf([], input.signal),
    });
    const cleanup = await Promise.race([
      setupEnforcer(ctx, { requestTimeoutMs: 50 }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("setup blocked")), 250)),
    ]);
    expect(typeof cleanup).toBe("function");
    cleanup();
  });

  it("queues a reminder for a dirty roleplay turn", async () => {
    const { ctx, prompts } = mockContext({
      subscribe: (input) =>
        streamOf([{ type: "session.idle", data: { sessionID: "s1" } }], input.signal),
    });
    const cleanup = await setupEnforcer(ctx, {
      cooldownMs: 0,
      requestTimeoutMs: 100,
    });
    await waitFor(() => prompts.length === 1);
    expect(prompts[0]).toContain("turn_commit");
    cleanup();
  });

  it("ignores build sessions even when tool inputs mention roleplay state", async () => {
    const buildMessages = [
      { info: { id: "u1", role: "user" }, parts: [{ type: "text", text: "fix the audit" }] },
      {
        info: { id: "a1", role: "assistant", agent: "build" },
        parts: [
          {
            type: "tool",
            name: "write",
            state: {
              input: {
                content: "roleplay_* campaign_update character_update turn_commit",
              },
            },
          },
        ],
      },
    ];
    const { ctx, hooks, prompts } = mockContext({
      context: async () => buildMessages,
      subscribe: (input) =>
        streamOf([{ type: "session.idle", data: { sessionID: "s1" } }], input.signal),
    });
    const cleanup = await setupEnforcer(ctx, { cooldownMs: 0, requestTimeoutMs: 100 });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(prompts).toHaveLength(0);
    const system: Array<{ type: "text"; text: string }> = [];
    hooks[0]!({ sessionID: "s1", system });
    expect(system).toHaveLength(0);
    cleanup();
  });

  it("continues with later events after a prompt times out", async () => {
    const inspectedSessions: string[] = [];
    const { ctx } = mockContext({
      context: async ({ sessionID }) => {
        inspectedSessions.push(sessionID);
        return messages();
      },
      prompt: () => new Promise(() => undefined),
      subscribe: (input) =>
        streamOf(
          [
            { type: "session.idle", data: { sessionID: "s1" } },
            { type: "session.idle", data: { sessionID: "s2" } },
          ],
          input.signal,
        ),
    });
    const cleanup = await setupEnforcer(ctx, {
      cooldownMs: 0,
      requestTimeoutMs: 20,
    });
    await waitFor(() => inspectedSessions.length >= 2, 500);
    expect(inspectedSessions).toEqual(["s1", "s2"]);
    cleanup();
  });

  it("disposes the context hook and aborts the event stream on cleanup", async () => {
    let disposed = false;
    let aborted = false;
    const { ctx, hooks } = mockContext({
      subscribe: (input) => {
        input.signal?.addEventListener(
          "abort",
          () => {
            aborted = true;
          },
          { once: true },
        );
        return streamOf([], input.signal);
      },
      hook: async (_name, callback) => {
        hooks.push(callback);
        return {
          dispose: () => {
            disposed = true;
          },
        };
      },
    });
    const cleanup = await setupEnforcer(ctx, { requestTimeoutMs: 50 });
    cleanup();
    expect(disposed).toBe(true);
    expect(aborted).toBe(true);
  });

  it("does not block the event loop when session context hangs", async () => {
    const { ctx, prompts } = mockContext({
      context: () => new Promise(() => undefined),
      subscribe: (input) =>
        streamOf([{ type: "session.idle", data: { sessionID: "s1" } }], input.signal),
    });
    const cleanup = await setupEnforcer(ctx, {
      cooldownMs: 0,
      requestTimeoutMs: 20,
    });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(prompts).toHaveLength(0);
    cleanup();
  });

  it("ignores context-hook events without a system array", async () => {
    const { ctx, hooks, prompts } = mockContext({
      subscribe: (input) =>
        streamOf([{ type: "session.idle", data: { sessionID: "s1" } }], input.signal),
    });
    const cleanup = await setupEnforcer(ctx, {
      cooldownMs: 0,
      requestTimeoutMs: 100,
    });
    expect(hooks).toHaveLength(1);
    await waitFor(() => prompts.length === 1);
    expect(() => hooks[0]!({ sessionID: "s1" })).not.toThrow();
    const system: Array<{ type: "text"; text: string }> = [];
    hooks[0]!({ sessionID: "s1", system });
    expect(system).toHaveLength(1);
    cleanup();
  });

  it("does nothing when mode is off", async () => {
    const { ctx, hooks } = mockContext();
    const cleanup = await setupEnforcer(ctx, { mode: "off" });
    expect(hooks).toHaveLength(0);
    cleanup();
  });
});
