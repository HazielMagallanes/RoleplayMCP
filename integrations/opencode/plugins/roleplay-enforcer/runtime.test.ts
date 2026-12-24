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
    ) => Promise<{ dispose(): void | Promise<void> }>;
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

describe("roleplay enforcer runtime edge paths", () => {
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it("handles malformed events, unknown reasons and invalid numeric options", async () => {
    const contextCalls: string[] = [];
    const events = [
      null,
      "bad-event",
      { type: 7, data: { sessionID: "" } },
      { type: "session.idle", data: { sessionID: "" } },
      { data: { sessionID: "unknown-reason" } },
    ];
    const { ctx } = mockContext({
      context: async ({ sessionID }) => {
        contextCalls.push(sessionID);
        return [];
      },
      subscribe: (input) => streamOf(events, input.signal),
    });
    for (const maxRemindersPerSession of ["5", 1.5, 2, 0]) {
      const loop = mockContext();
      const cleanupLoop = await setupEnforcer(loop.ctx, {
        requestTimeoutMs: 0,
        maxRemindersPerSession: maxRemindersPerSession as number,
        cooldownMs: -1,
      });
      cleanupLoop();
    }
    for (const toolPrefix of ["custom_", "", 123 as unknown as string]) {
      const loop = mockContext();
      const cleanupLoop = await setupEnforcer(loop.ctx, {
        requestTimeoutMs: 5,
        toolPrefix,
      });
      cleanupLoop();
    }
    const cleanup = await setupEnforcer(ctx, {
      requestTimeoutMs: 100,
      maxRemindersPerSession: 1.5,
      cooldownMs: -1,
      toolPrefix: "",
    });
    await waitFor(() => contextCalls.includes("unknown-reason"));
    expect(contextCalls).toEqual(["unknown-reason"]);
    cleanup();
  });

  it("returns before refetching after cooldown and deduplicates inspected messages", async () => {
    let cooldownCalls = 0;
    const cooldownPrompts: string[] = [];
    const cooldown = mockContext({
      context: async () => {
        cooldownCalls += 1;
        return messages();
      },
      prompt: async (input) => {
        cooldownPrompts.push(input.text);
      },
      subscribe: (input) =>
        streamOf(
          [
            { type: "session.idle", data: { sessionID: "cool" } },
            { type: "session.idle", data: { sessionID: "cool" } },
          ],
          input.signal,
        ),
    });
    const cleanupCooldown = await setupEnforcer(cooldown.ctx, {
      cooldownMs: 5000,
      requestTimeoutMs: 100,
    });
    await waitFor(() => cooldownPrompts.length === 1);
    await sleep(25);
    expect(cooldownCalls).toBe(1);
    expect(cooldownPrompts).toHaveLength(1);
    cleanupCooldown();

    let dedupeCalls = 0;
    const dedupePrompts: string[] = [];
    const dedupe = mockContext({
      context: async () => {
        dedupeCalls += 1;
        return messages();
      },
      prompt: async (input) => {
        dedupePrompts.push(input.text);
      },
      subscribe: (input) =>
        streamOf(
          [
            { type: "session.idle", data: { sessionID: "dup" } },
            { type: "session.idle", data: { sessionID: "dup" } },
            { type: "session.execution.succeeded", data: { sessionID: "dup" } },
          ],
          input.signal,
        ),
    });
    const cleanupDedupe = await setupEnforcer(dedupe.ctx, {
      cooldownMs: 0,
      requestTimeoutMs: 100,
    });
    await waitFor(() => dedupeCalls >= 3);
    await waitFor(() => dedupePrompts.length === 1);
    expect(dedupePrompts).toHaveLength(1);
    cleanupDedupe();
  });

  it("ignores missing, empty, plain and uncommitted inspection states", async () => {
    const warnings: unknown[] = [];
    const outputs = new Map<string, unknown>([
      ["null", null],
      ["empty", []],
      ["no-id", [{ info: { role: "assistant" }, parts: [] }]],
      ["plain", [{ info: { id: "a1", role: "assistant" }, parts: [] }]],
    ]);
    let calls = 0;
    const prompts: string[] = [];
    const { ctx } = mockContext({
      context: async ({ sessionID }) => {
        calls += 1;
        return outputs.get(sessionID);
      },
      prompt: async (input) => {
        prompts.push(input.text);
      },
      subscribe: (input) =>
        streamOf(
          ["null", "empty", "no-id", "plain"].map((sessionID) => ({
            type: "session.idle",
            data: { sessionID },
          })),
          input.signal,
        ),
    });
    ctx.log = { warn: (message, error) => warnings.push([message, error]) };
    const cleanup = await setupEnforcer(ctx, { cooldownMs: 0, requestTimeoutMs: 100 });
    await waitFor(() => calls >= 4);
    await sleep(10);
    expect(prompts).toHaveLength(0);
    expect(warnings).toHaveLength(0);
    cleanup();
  });

  it("activates sessions on commits, enforces agent hooks and reports hook errors", async () => {
    const warnings: unknown[] = [];
    const contextMessages = (sessionID: string) =>
      sessionID === "commit"
        ? [
            { info: { id: "u1", role: "user" }, parts: [] },
            {
              info: { id: "a1", role: "assistant", agent: "roleplay" },
              parts: [
                {
                  type: "tool",
                  name: "roleplay_turn_commit",
                  state: { input: {} },
                },
              ],
            },
          ]
        : [
            { info: { id: "u2", role: "user" }, parts: [] },
            {
              info: { id: "a2", role: "assistant", agent: "roleplay" },
              parts: [
                {
                  type: "tool",
                  name: "roleplay_campaign_context",
                  state: { input: {} },
                },
              ],
            },
          ];
    const { ctx, hooks, prompts } = mockContext({
      context: async ({ sessionID }) => contextMessages(sessionID),
      subscribe: (input) =>
        streamOf(
          [
            { type: "session.idle", data: { sessionID: "commit" } },
            { type: "session.idle", data: { sessionID: "uncommitted" } },
          ],
          input.signal,
        ),
    });
    ctx.log = { warn: (message, error) => warnings.push([message, error]) };
    const cleanup = await setupEnforcer(ctx, { cooldownMs: 0, requestTimeoutMs: 100 });
    await sleep(20);
    expect(prompts).toHaveLength(0);
    expect(hooks).toHaveLength(1);
    const hook = hooks[0] as unknown as (event: unknown) => void;

    const system: Array<{ type: "text"; text: string }> = [];
    hook({ sessionID: "commit", agent: "roleplay", system });
    expect(system).toHaveLength(1);
    hook({ sessionID: "commit", agent: "build", system });
    expect(system).toHaveLength(1);
    hook({ sessionID: "commit", system });
    expect(system).toHaveLength(2);
    hook(null);
    hook({ sessionID: 42, system });
    hook({ sessionID: "commit", system: "not-array" });
    expect(system).toHaveLength(2);
    hook({
      sessionID: "commit",
      get system(): unknown {
        throw new Error("hook boom");
      },
    });
    expect(
      warnings.some((entry) => String((entry as unknown[])[0]).includes("context hook failed")),
    ).toBe(true);
    cleanup();
  });

  it("limits reminders per session and honors strict mode from context options", async () => {
    let calls = 0;
    const prompts: string[] = [];
    const { ctx } = mockContext({
      context: async ({ sessionID }) => [
        { info: { id: "u1", role: "user" }, parts: [] },
        {
          info: { id: `a-${sessionID}-${++calls}`, role: "assistant", agent: "roleplay" },
          parts: [{ type: "tool", name: "roleplay_stats_adjust", state: { input: {} } }],
        },
      ],
      prompt: async (input) => {
        prompts.push(input.text);
      },
      subscribe: (input) =>
        streamOf(
          [
            { type: "session.idle", data: { sessionID: "max" } },
            { type: "session.execution.succeeded", data: { sessionID: "max" } },
          ],
          input.signal,
        ),
    });
    ctx.options = { mode: "strict" };
    const cleanup = await setupEnforcer(ctx, {
      cooldownMs: 0,
      maxRemindersPerSession: 1,
      requestTimeoutMs: 100,
    });
    await waitFor(() => calls >= 2);
    await waitFor(() => prompts.length === 1);
    await sleep(20);
    expect(prompts).toHaveLength(1);
    cleanup();
  });

  it("reports rejected context calls and hook registration failures", async () => {
    const warnings: Array<[unknown, unknown]> = [];
    const { ctx } = mockContext({
      context: async ({ sessionID }) => {
        if (sessionID === "error") throw new Error("context failed");
        // Exercise the non-Error rejection wrapper in withTimeout.
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        return Promise.reject("context string");
      },
      subscribe: (input) =>
        streamOf(
          [
            { type: "session.idle", data: { sessionID: "error" } },
            { type: "session.execution.succeeded", data: { sessionID: "string" } },
          ],
          input.signal,
        ),
    });
    ctx.log = { warn: (message, error) => warnings.push([message, error]) };
    const cleanup = await setupEnforcer(ctx, { cooldownMs: 0, requestTimeoutMs: 100 });
    await waitFor(() => warnings.length >= 2);
    expect(warnings.every(([message]) => String(message).includes("inspection failed"))).toBe(true);
    cleanup();

    const hookWarnings: Array<[unknown, unknown]> = [];
    const failedHook = mockContext({
      hook: async () => {
        throw new Error("hook registration failed");
      },
    });
    failedHook.ctx.log = {
      warn: (message, error) => hookWarnings.push([message, error]),
    };
    const cleanupFailed = await setupEnforcer(failedHook.ctx, {
      requestTimeoutMs: 100,
    });
    cleanupFailed();
    cleanupFailed();
    expect(hookWarnings.some(([message]) => String(message).includes("could not register"))).toBe(
      true,
    );
  });

  it("handles rejected context hook registration and disposal failures", async () => {
    const syncWarnings: unknown[] = [];
    const sync = mockContext({
      hook: async () => ({
        dispose: () => {
          throw new Error("dispose sync");
        },
      }),
    });
    sync.ctx.log = { warn: (message, error) => syncWarnings.push([message, error]) };
    const cleanupSync = await setupEnforcer(sync.ctx, { requestTimeoutMs: 100 });
    cleanupSync();
    expect(syncWarnings.length).toBeGreaterThan(0);

    const asyncWarnings: unknown[] = [];
    const asyncHook = mockContext({
      hook: async () => ({
        dispose: () => Promise.reject(new Error("dispose async")),
      }),
    });
    asyncHook.ctx.log = {
      warn: (message, error) => asyncWarnings.push([message, error]),
    };
    const cleanupAsync = await setupEnforcer(asyncHook.ctx, { requestTimeoutMs: 100 });
    cleanupAsync();
    await waitFor(() => asyncWarnings.length > 0);
  });

  it("aborts while waiting on a context call and skips aborted stream errors", async () => {
    let release: (() => void) | undefined;
    let contextCalls = 0;
    const warnings: unknown[] = [];
    const refs: { cleanup?: () => void } = {};
    const { ctx } = mockContext({
      context: async () => {
        contextCalls += 1;
        refs.cleanup?.();
        return messages();
      },
      subscribe: (input) => ({
        async *[Symbol.asyncIterator]() {
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          yield { type: "session.idle", data: { sessionID: "aborted-call" } };
          if (!input.signal?.aborted) {
            await new Promise<void>((resolve) => {
              input.signal?.addEventListener("abort", () => resolve(), { once: true });
            });
          }
        },
      }),
    });
    ctx.log = { warn: (message, error) => warnings.push([message, error]) };
    refs.cleanup = await setupEnforcer(ctx, { cooldownMs: 0, requestTimeoutMs: 100 });
    release?.();
    await waitFor(() => contextCalls === 1);
    await sleep(20);
    expect(warnings).toHaveLength(0);

    let releaseSecond: (() => void) | undefined;
    const second = mockContext({
      subscribe: (input) => ({
        async *[Symbol.asyncIterator]() {
          await new Promise<void>((resolve) => {
            releaseSecond = resolve;
          });
          if (input.signal?.aborted) throw new Error("late stream failure");
          yield { type: "session.idle", data: { sessionID: "after-cleanup" } };
        },
      }),
    });
    const secondWarnings: unknown[] = [];
    second.ctx.log = {
      warn: (message, error) => secondWarnings.push([message, error]),
    };
    const cleanupSecond = await setupEnforcer(second.ctx, { requestTimeoutMs: 100 });
    cleanupSecond();
    releaseSecond?.();
    await sleep(20);
    expect(secondWarnings).toHaveLength(0);

    let releaseThird: (() => void) | undefined;
    let thirdCalls = 0;
    const third = mockContext({
      context: async () => {
        thirdCalls += 1;
        return messages();
      },
      subscribe: () => ({
        async *[Symbol.asyncIterator]() {
          await new Promise<void>((resolve) => {
            releaseThird = resolve;
          });
          yield { type: "session.idle", data: { sessionID: "late-event" } };
        },
      }),
    });
    const cleanupThird = await setupEnforcer(third.ctx, { requestTimeoutMs: 100 });
    cleanupThird();
    releaseThird?.();
    await sleep(20);
    expect(thirdCalls).toBe(0);
  });

  it("warns when the event stream throws", async () => {
    const warnings: unknown[] = [];
    const { ctx } = mockContext({
      subscribe: () => ({
        async *[Symbol.asyncIterator]() {
          if (Date.now() > 0) throw new Error("stream exploded");
          yield null;
        },
      }),
    });
    ctx.log = { warn: (message, error) => warnings.push([message, error]) };
    const cleanup = await setupEnforcer(ctx, { requestTimeoutMs: 100 });
    await waitFor(() => warnings.length > 0);
    expect(
      warnings.some((entry) => String((entry as unknown[])[0]).includes("event loop stopped")),
    ).toBe(true);
    cleanup();
  });

  it("caps sessions and inspected message tracking", async () => {
    let calls = 0;
    const events = Array.from({ length: 5001 }, (_, index) => ({
      type: "session.idle",
      data: { sessionID: `cap-${index}` },
    }));
    const { ctx, prompts } = mockContext({
      context: async () => {
        calls += 1;
        return [
          { info: { id: "u1", role: "user" }, parts: [] },
          {
            info: { id: "a1", role: "assistant", agent: "build" },
            parts: [{ type: "tool", name: "write", state: { input: {} } }],
          },
        ];
      },
      subscribe: (input) => streamOf(events, input.signal),
    });
    const cleanup = await setupEnforcer(ctx, { cooldownMs: 0, requestTimeoutMs: 100 });
    await waitFor(() => calls === 5001, 15_000);
    expect(prompts).toHaveLength(0);
    cleanup();
  }, 20_000);
});
