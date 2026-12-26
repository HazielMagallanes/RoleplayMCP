import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LocalMediaStore,
  conflict,
  createCampaign,
  createLogger,
  type AppConfig,
  type ResolvedCampaign,
} from "@roleplay/core";
import { createWebApp } from "../src/app.js";
import { ChatUnavailableError } from "../src/chat/errors.js";
import type { ChatApi } from "../src/types.js";
import { startTestDatabase, type TestDatabase } from "../../core/test/test-db.js";

let testDb: TestDatabase;
let mediaDir: string;

beforeAll(async () => {
  testDb = await startTestDatabase();
  mediaDir = await mkdtemp(join(tmpdir(), "roleplay-web-chat-routes-"));
}, 120_000);

afterAll(async () => {
  await testDb.stop();
  await rm(mediaDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
}, 30_000);

function config(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    databaseUrl: testDb.connectionString,
    mediaDir,
    importDir: mediaDir,
    webHost: "127.0.0.1",
    webPort: 4317,
    logLevel: "silent",
    ...overrides,
  };
}

function fakeState(campaign: ResolvedCampaign) {
  return {
    session: { id: "ses_1", title: `Chat: ${campaign.name}`, agent: "roleplay", model: null },
    messages: [],
    permissions: [],
    forms: [],
    running: false,
  };
}

function fakeChat(overrides: Partial<ChatApi> = {}): ChatApi {
  return {
    state: vi.fn(async (campaign: ResolvedCampaign) => fakeState(campaign)),
    listSessions: vi.fn(async () => ({
      sessions: [
        {
          id: "ses_candidate",
          title: "Harbor campaign",
          agent: "roleplay",
          model: { providerID: "p", id: "m" },
          createdAt: 1,
          updatedAt: 2,
          directory: "/campaigns",
          running: false,
          linkedCampaign: null,
        },
      ],
      nextCursor: "next",
    })),
    ensureLinked: vi.fn(async () => undefined),
    linkSession: vi.fn(async (campaign: ResolvedCampaign) => fakeState(campaign)),
    send: vi.fn(async () => ({ accepted: true as const, messageId: "msg_1", createdAt: 10 })),
    interrupt: vi.fn(async () => ({ interrupted: true })),
    replyPermission: vi.fn(async () => ({ ok: true as const })),
    replyForm: vi.fn(async () => ({ ok: true as const })),
    cancelForm: vi.fn(async () => ({ ok: true as const })),
    async *events() {
      yield { type: "status" as const, running: true };
      yield { type: "text" as const, messageId: "msg_a", delta: "Hi" };
    },
    close: vi.fn(async () => undefined),
    ...overrides,
  };
}

function makeApp(
  chat: ChatApi | null = fakeChat(),
  options: { apiToken?: string; desktop?: boolean } = {},
) {
  return createWebApp({
    db: testDb.handle.db,
    config: config(options.apiToken ? { apiToken: options.apiToken } : {}),
    mediaStore: new LocalMediaStore(mediaDir),
    logger: createLogger("silent", 1),
    desktop: options.desktop,
    ...(chat ? { chat } : {}),
  }).app;
}

describe("chat routes", () => {
  it("are absent unless the desktop chat backend is configured", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Route Crown" });
    const app = makeApp(null);
    expect((await app.request(`/api/campaigns/${campaign.slug}/chat`)).status).toBe(404);
  });

  it("reads state, sends messages and runs chat actions", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Route Crown" });
    const chat = fakeChat();
    const app = makeApp(chat);

    const state = await app.request(`/api/campaigns/${campaign.slug}/chat`);
    expect(state.status).toBe(200);
    expect(await state.json()).toMatchObject({
      session: { id: "ses_1", title: "Chat: Route Crown" },
      running: false,
    });
    expect(chat.state).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Route Crown", slug: campaign.slug }),
    );

    const send = await app.request(`/api/campaigns/${campaign.id}/chat/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: " Continue " }),
    });
    expect(send.status).toBe(200);
    expect(await send.json()).toEqual({ accepted: true, messageId: "msg_1", createdAt: 10 });
    expect(chat.send).toHaveBeenCalledWith(expect.objectContaining({ id: campaign.id }), {
      text: "Continue",
    });

    const interrupt = await app.request(`/api/campaigns/${campaign.slug}/chat/interrupt`, {
      method: "POST",
    });
    expect(interrupt.status).toBe(200);
    expect(await interrupt.json()).toEqual({ interrupted: true });

    const permission = await app.request(`/api/campaigns/${campaign.slug}/chat/permissions/per_1`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ decision: "always" }),
    });
    expect(permission.status).toBe(200);
    expect(await permission.json()).toEqual({ ok: true });
    expect(chat.replyPermission).toHaveBeenCalledWith(
      expect.objectContaining({ id: campaign.id }),
      "per_1",
      { decision: "always" },
    );

    const form = await app.request(`/api/campaigns/${campaign.slug}/chat/forms/frm_1`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answer: { q0: "Blue", q1: ["A"], q2: 2, q3: true } }),
    });
    expect(form.status).toBe(200);
    expect(await form.json()).toEqual({ ok: true });
    expect(chat.replyForm).toHaveBeenCalledWith(
      expect.objectContaining({ id: campaign.id }),
      "frm_1",
      { answer: { q0: "Blue", q1: ["A"], q2: 2, q3: true } },
    );

    const cancel = await app.request(`/api/campaigns/${campaign.slug}/chat/forms/frm_1/cancel`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Skip" }),
    });
    expect(cancel.status).toBe(200);
    expect(await cancel.json()).toEqual({ ok: true });
    expect(chat.cancelForm).toHaveBeenCalledWith(
      expect.objectContaining({ id: campaign.id }),
      "frm_1",
      { message: "Skip" },
    );
  });

  it("lists candidate sessions and links existing or new sessions", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Link Crown" });
    const chat = fakeChat();
    const app = makeApp(chat);

    const list = await app.request(
      `/api/campaigns/${campaign.slug}/chat/sessions?q=harbor&limit=5&cursor=abc`,
    );
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({
      sessions: [{ id: "ses_candidate", title: "Harbor campaign" }],
      nextCursor: "next",
    });
    expect(chat.listSessions).toHaveBeenCalledWith({ q: "harbor", limit: 5, cursor: "abc" });

    const defaults = await app.request(`/api/campaigns/${campaign.slug}/chat/sessions`);
    expect(defaults.status).toBe(200);
    expect(chat.listSessions).toHaveBeenLastCalledWith({ limit: 20 });

    const existing = await app.request(`/api/campaigns/${campaign.slug}/chat/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "existing", sessionId: "  ses_1  " }),
    });
    expect(existing.status).toBe(200);
    expect(await existing.json()).toMatchObject({ session: { id: "ses_1" } });
    expect(chat.linkSession).toHaveBeenCalledWith(expect.objectContaining({ id: campaign.id }), {
      mode: "existing",
      sessionId: "ses_1",
    });

    const created = await app.request(`/api/campaigns/${campaign.slug}/chat/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "new" }),
    });
    expect(created.status).toBe(200);
    expect(chat.linkSession).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: campaign.id }),
      {
        mode: "new",
      },
    );

    const invalidQuery = await app.request(
      `/api/campaigns/${campaign.slug}/chat/sessions?limit=500`,
    );
    expect(invalidQuery.status).toBe(400);

    const invalidLink = await app.request(`/api/campaigns/${campaign.slug}/chat/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "existing", sessionId: "   " }),
    });
    expect(invalidLink.status).toBe(400);
    expect(chat.linkSession).toHaveBeenCalledTimes(2);
  });

  it("rejects stream connections for an unlinked campaign", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Unlinked Crown" });
    const chat = fakeChat({
      ensureLinked: vi.fn(async () => {
        throw conflict("Link this campaign to an OpenCode session first.");
      }),
    });
    const app = makeApp(chat);
    const response = await app.request(`/api/campaigns/${campaign.slug}/chat/events`);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "CONFLICT", message: "Link this campaign to an OpenCode session first." },
    });
  });

  it("validates chat bodies and identifiers", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Validation Crown" });
    const chat = fakeChat();
    const app = makeApp(chat);

    const missingBody = await app.request(`/api/campaigns/${campaign.slug}/chat/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    expect(missingBody.status).toBe(400);
    expect(await missingBody.json()).toMatchObject({
      error: { code: "BAD_REQUEST", message: "A JSON body is required." },
    });

    const blank = await app.request(`/api/campaigns/${campaign.slug}/chat/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "   " }),
    });
    expect(blank.status).toBe(400);
    expect(await blank.json()).toMatchObject({ error: { code: "BAD_REQUEST" } });

    const malformed = await app.request(`/api/campaigns/${campaign.slug}/chat/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    });
    expect(malformed.status).toBe(400);

    const badDecision = await app.request(
      `/api/campaigns/${campaign.slug}/chat/permissions/per_1`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision: "sometimes" }),
      },
    );
    expect(badDecision.status).toBe(400);

    const badForm = await app.request(`/api/campaigns/${campaign.slug}/chat/forms/frm_1`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answer: { q0: { nested: true } } }),
    });
    expect(badForm.status).toBe(400);

    const blankPermission = await app.request(
      `/api/campaigns/${campaign.slug}/chat/permissions/%20`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision: "once" }),
      },
    );
    expect(blankPermission.status).toBe(400);

    expect(chat.send).not.toHaveBeenCalled();
    expect(chat.replyPermission).not.toHaveBeenCalled();
    expect(chat.replyForm).not.toHaveBeenCalled();
  });

  it("maps unavailable chat errors to sanitized 503 responses", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Unavailable Crown" });
    const app = makeApp(
      fakeChat({
        state: vi.fn(async () => {
          throw new ChatUnavailableError(
            "OpenCode CLI was not found. Install OpenCode or set ROLEPLAY_OPENCODE_BIN.",
          );
        }),
        send: vi.fn(async () => {
          throw new ChatUnavailableError("OpenCode chat is unavailable.");
        }),
      }),
    );
    const state = await app.request(`/api/campaigns/${campaign.slug}/chat`);
    expect(state.status).toBe(503);
    expect(await state.json()).toMatchObject({
      error: {
        code: "SERVICE_UNAVAILABLE",
        message: "OpenCode CLI was not found. Install OpenCode or set ROLEPLAY_OPENCODE_BIN.",
      },
    });

    const send = await app.request(`/api/campaigns/${campaign.slug}/chat/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "Hello" }),
    });
    expect(send.status).toBe(503);
    expect(await send.json()).toMatchObject({
      error: { code: "SERVICE_UNAVAILABLE", message: "OpenCode chat is unavailable." },
    });
  });

  it("streams mapped chat events as server-sent events", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Stream Crown" });
    const app = makeApp();
    const response = await app.request(`/api/campaigns/${campaign.slug}/chat/events`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/text\/event-stream/);
    const body = await response.text();
    expect(body).toContain('data: {"type":"status","running":true}');
    expect(body).toContain('data: {"type":"text","messageId":"msg_a","delta":"Hi"}');
  });

  it("aborts the upstream chat event stream when the SSE client disconnects", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Abort Crown" });
    let aborted = false;
    const chat = fakeChat({
      async *events(_campaign, signal) {
        yield { type: "status" as const, running: true };
        await new Promise<void>((resolve) => {
          signal?.addEventListener("abort", () => {
            aborted = true;
            resolve();
          });
        });
      },
    });
    const app = makeApp(chat);
    const response = await app.request(`/api/campaigns/${campaign.slug}/chat/events`);
    expect(response.status).toBe(200);
    const body = response.body as unknown as ReadableStream<Uint8Array>;
    const reader = body.getReader();
    const first = await reader.read();
    expect(new TextDecoder().decode(first.value)).toContain('"running":true');
    await reader.cancel();
    await vi.waitFor(() => expect(aborted).toBe(true));
  });

  it("logs stream failures without breaking the SSE response", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Stream Failure Crown" });
    const logger = createLogger("silent", 1);
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => logger);
    const unavailable = createWebApp({
      db: testDb.handle.db,
      config: config(),
      mediaStore: new LocalMediaStore(mediaDir),
      logger,
      chat: fakeChat({
        async *events() {
          throw new ChatUnavailableError("OpenCode chat is unavailable.");
          yield { type: "status" as const, running: false };
        },
      }),
    }).app;
    const first = await unavailable.request(`/api/campaigns/${campaign.slug}/chat/events`);
    expect(first.status).toBe(200);
    expect(await first.text()).toBe("");
    const firstCall = warn.mock.calls.at(0);
    expect(firstCall?.[1]).toBe("chat stream unavailable");

    const broken = createWebApp({
      db: testDb.handle.db,
      config: config(),
      mediaStore: new LocalMediaStore(mediaDir),
      logger,
      chat: fakeChat({
        async *events() {
          throw new Error("stream exploded");
          yield { type: "status" as const, running: false };
        },
      }),
    }).app;
    const second = await broken.request(`/api/campaigns/${campaign.slug}/chat/events`);
    expect(second.status).toBe(200);
    expect(await second.text()).toBe("");
    const secondCall = warn.mock.calls.at(1);
    expect(secondCall?.[1]).toBe("chat stream failed");
    const loggedCalls = warn.mock.calls as unknown as [unknown, string][];
    expect(
      loggedCalls.every((call) => {
        const fields = call[0] as { requestId?: unknown };
        return typeof fields.requestId === "string";
      }),
    ).toBe(true);
  });

  it("enforces API token auth and same-origin mutation rules", async () => {
    const campaign = await createCampaign(testDb.handle.db, { name: "Auth Crown" });
    const app = makeApp(fakeChat(), { apiToken: "secret-token" });

    const unauthenticated = await app.request(`/api/campaigns/${campaign.slug}/chat`);
    expect(unauthenticated.status).toBe(401);

    const authenticated = await app.request(`/api/campaigns/${campaign.slug}/chat`, {
      headers: { authorization: "Bearer secret-token" },
    });
    expect(authenticated.status).toBe(200);

    const crossOrigin = await app.request(`/api/campaigns/${campaign.slug}/chat/interrupt`, {
      method: "POST",
      headers: {
        authorization: "Bearer secret-token",
        origin: "https://evil.example",
      },
    });
    expect(crossOrigin.status).toBe(403);

    const postUnauthenticated = await app.request(
      `/api/campaigns/${campaign.slug}/chat/interrupt`,
      { method: "POST" },
    );
    expect(postUnauthenticated.status).toBe(401);
  });
});
