import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCampaign,
  getCampaignChatSession,
  saveCampaignChatSession,
  type Logger,
  type ResolvedCampaign,
} from "@roleplay/core";
import { ChatUnavailableError } from "../src/chat/errors.js";
import {
  CampaignChatService,
  campaignBindingText,
  mapOpenCodeEvent,
  mapOpenCodeMessages,
  type CampaignChatServiceOptions,
} from "../src/chat/service.js";
import type { OpenCodeMessage } from "../src/chat/opencode-client.js";
import {
  startMockOpenCode,
  type MockOpenCodeIntercept,
  type MockOpenCodeServer,
} from "./chat-support.js";
import { startTestDatabase, type TestDatabase } from "../../core/test/test-db.js";

let testDb: TestDatabase;
let server: MockOpenCodeServer;
let workspaceDir: string;
let intercept: MockOpenCodeIntercept | undefined;
const logger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
} as unknown as Logger;

beforeAll(async () => {
  testDb = await startTestDatabase();
  workspaceDir = await mkdtemp(join(tmpdir(), "roleplay-chat-workspace-"));
  server = await startMockOpenCode({
    onRequest: (req, res, url, body) => intercept?.(req, res, url, body) ?? false,
  });
}, 120_000);

afterAll(async () => {
  await server.close();
  await testDb.stop();
  await rm(workspaceDir, { recursive: true, force: true });
}, 60_000);

beforeEach(async () => {
  await testDb.reset();
  server.state.sessions.clear();
  server.state.nextSessionId = "ses_default";
  server.state.messages = [];
  server.state.messagePages = {};
  server.state.active = {};
  server.state.permissions = [];
  server.state.forms = [];
  server.state.sse = (_req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end();
  };
  server.calls.length = 0;
  intercept = undefined;
});

afterEach(() => {
  server.state.sse = (_req, res) => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end();
  };
});

async function campaign(name = "Chat Crown"): Promise<ResolvedCampaign> {
  return createCampaign(testDb.handle.db, { name });
}

function makeService(overrides: Partial<CampaignChatServiceOptions> = {}): CampaignChatService {
  return new CampaignChatService({
    db: testDb.handle.db,
    connect: async () => ({ baseUrl: server.url, password: server.password }),
    workspaceDir,
    logger,
    ...overrides,
  });
}

const sampleForm = {
  id: "frm_1",
  sessionID: "ses_default",
  title: "Question",
  fields: [
    {
      key: "q0",
      type: "string",
      title: "Choice",
      required: true,
      custom: true,
      options: [{ value: "a", label: "Option A", description: "First" }],
      format: "date",
      url: "https://example.com",
    },
    { key: "q1", type: "multiselect", options: [{ value: "b", label: "B" }] },
  ],
};

describe("chat mapping helpers", () => {
  it("maps OpenCode messages and tool statuses", () => {
    const messages = mapOpenCodeMessages([
      { id: "u1", type: "user", text: "Hello", time: { created: 10 } },
      { id: "u2", type: "user" },
      {
        id: "a1",
        type: "assistant",
        time: { created: 20 },
        content: [
          { type: "text", text: "Hel" },
          { type: "text" },
          { type: "text", text: "lo" },
          { type: "tool", id: "t1", name: "read", state: { status: "completed" } },
          { type: "tool", state: { status: "error" } },
        ],
      },
      {
        id: "a2",
        type: "assistant",
        content: [{ type: "tool", id: "t2", name: "roleplay_context" }],
      },
      { id: "a3", type: "assistant" },
      { id: "a4", type: "assistant", content: [{ type: "reasoning", text: "..." }] },
      { id: "other", type: "system", text: "ignored" },
      { id: "malformed" } as unknown as OpenCodeMessage,
    ]);
    expect(messages).toEqual([
      { id: "u1", role: "user", text: "Hello", createdAt: 10 },
      { id: "u2", role: "user", text: "", createdAt: 0 },
      {
        id: "a1",
        role: "assistant",
        text: "Hello",
        createdAt: 20,
        tools: [
          { id: "t1", name: "read", status: "completed" },
          { id: "", name: "Tool", status: "failed" },
        ],
      },
      {
        id: "a2",
        role: "assistant",
        text: "",
        createdAt: 0,
        tools: [{ id: "t2", name: "roleplay_context", status: "running" }],
      },
    ]);
  });

  it("builds the campaign binding prompt", () => {
    const text = campaignBindingText({ id: "campaign-1", name: "Crown", slug: "crown" });
    expect(text).toContain("Crown");
    expect(text).toContain("crown");
    expect(text).toContain("campaign-1");
    expect(text).toContain("never ask which campaign");
  });

  it("maps every streamed OpenCode event for the campaign session", () => {
    const sid = "ses_target";
    const cases: [unknown, unknown][] = [
      [
        { type: "session.execution.started", data: { sessionID: sid } },
        { type: "status", running: true },
      ],
      [
        { type: "session.execution.succeeded", data: { sessionID: sid } },
        { type: "status", running: false, outcome: "succeeded" },
      ],
      [
        { type: "session.execution.failed", data: { sessionID: sid } },
        { type: "status", running: false, outcome: "failed" },
      ],
      [
        { type: "session.execution.interrupted", data: { sessionID: sid } },
        { type: "status", running: false, outcome: "interrupted" },
      ],
      [
        {
          type: "session.text.delta",
          data: { sessionID: sid, assistantMessageID: "msg_a", delta: "Hi" },
        },
        { type: "text", messageId: "msg_a", delta: "Hi" },
      ],
      [
        {
          type: "session.tool.input.started",
          data: { sessionID: sid, id: "tool_1", name: "read" },
        },
        { type: "tool", id: "tool_1", name: "read", status: "running" },
      ],
      [
        { type: "session.tool.success", data: { sessionID: sid, id: "tool_1" } },
        { type: "tool", id: "tool_1", status: "completed" },
      ],
      [
        { type: "session.tool.failed", data: { sessionID: sid, id: "tool_1" } },
        { type: "tool", id: "tool_1", status: "failed" },
      ],
      [
        {
          type: "permission.asked",
          data: {
            id: "per_1",
            sessionID: sid,
            action: "roleplay_image_attach",
            resources: ["https://example.com"],
            message: "Approve art",
          },
        },
        {
          type: "permission",
          permission: {
            id: "per_1",
            action: "roleplay_image_attach",
            resources: ["https://example.com"],
            message: "Approve art",
          },
        },
      ],
      [
        {
          type: "permission.asked",
          data: { id: "per_2", sessionID: sid, action: "read", resources: [] },
        },
        {
          type: "permission",
          permission: { id: "per_2", action: "read", resources: [], message: null },
        },
      ],
      [
        { type: "permission.replied", data: { sessionID: sid, requestID: "per_1" } },
        { type: "permission_replied", requestId: "per_1" },
      ],
      [
        { type: "form.created", data: { form: { ...sampleForm, sessionID: sid } } },
        {
          type: "form",
          form: {
            id: "frm_1",
            title: "Question",
            fields: sampleForm.fields,
          },
        },
      ],
      [
        { type: "form.replied", data: { sessionID: sid, id: "frm_1" } },
        { type: "form_settled", formId: "frm_1" },
      ],
      [
        { type: "form.cancelled", data: { sessionID: sid, id: "frm_1" } },
        { type: "form_settled", formId: "frm_1" },
      ],
    ];
    for (const [event, expected] of cases) {
      expect(mapOpenCodeEvent(event as never, sid), JSON.stringify(event)).toEqual(expected);
    }
    expect(mapOpenCodeEvent({ type: "unknown.event" }, sid)).toBeNull();
    expect(
      mapOpenCodeEvent({ type: "session.text.delta", data: { sessionID: "other" } }, sid),
    ).toBeNull();
    expect(
      mapOpenCodeEvent(
        { type: "form.created", data: { form: { ...sampleForm, sessionID: "other" } } },
        sid,
      ),
    ).toBeNull();
  });
});

describe("CampaignChatService", () => {
  it("returns unlinked state without starting OpenCode and requires linking for actions", async () => {
    const chatCampaign = await campaign("Unlinked Crown");
    const connect = vi.fn(async () => ({ baseUrl: server.url, password: server.password }));
    const service = makeService({ connect });

    await expect(service.state(chatCampaign)).resolves.toEqual({
      session: null,
      messages: [],
      permissions: [],
      forms: [],
      running: false,
    });
    expect(connect).not.toHaveBeenCalled();
    expect(server.calls).toHaveLength(0);
    await expect(service.ensureLinked(chatCampaign)).rejects.toMatchObject({
      code: "CONFLICT",
      message: "Link this campaign to an OpenCode session first.",
    });
    await expect(service.send(chatCampaign, { text: "Hello" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(service.interrupt(chatCampaign)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      service.replyPermission(chatCampaign, "per_1", { decision: "once" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      service.replyForm(chatCampaign, "frm_1", { answer: { q0: "x" } }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(service.cancelForm(chatCampaign, "frm_1", {})).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(service.events(chatCampaign).next()).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("links an existing OpenCode session without modifying it and is idempotent", async () => {
    const chatCampaign = await campaign("Running Crown");
    const target = {
      id: "ses_existing",
      title: "Existing campaign",
      agent: "roleplay",
      model: { providerID: "test-provider", id: "test-model" },
      location: { directory: "/campaigns/demo" },
      metadata: { note: "keep me" },
      time: { created: 10, updated: 20 },
    };
    server.state.sessions.set("ses_existing", target);
    server.state.messages = [
      { id: "msg_u", type: "user", text: "Before the update", time: { created: 11 } },
    ];
    const service = makeService();

    await expect(service.state(chatCampaign)).resolves.toMatchObject({ session: null });
    const linked = await service.linkSession(chatCampaign, {
      mode: "existing",
      sessionId: "  ses_existing  ",
    });
    expect(linked).toMatchObject({
      session: {
        id: "ses_existing",
        title: "Existing campaign",
        agent: "roleplay",
        model: { providerID: "test-provider", id: "test-model" },
      },
      messages: [{ id: "msg_u", role: "user", text: "Before the update", createdAt: 11 }],
      running: false,
    });
    expect(server.calls.filter((call) => call.method !== "GET")).toHaveLength(0);
    expect(server.calls.some((call) => call.path.endsWith("/synthetic"))).toBe(false);
    expect(server.state.sessions.get("ses_existing")).toEqual(target);
    expect(
      (await getCampaignChatSession(testDb.handle.db, chatCampaign.id))?.opencodeSessionId,
    ).toBe("ses_existing");
    await expect(service.ensureLinked(chatCampaign)).resolves.toBeUndefined();

    await expect(
      service.linkSession(chatCampaign, { mode: "existing", sessionId: "ses_existing" }),
    ).resolves.toMatchObject({ session: { id: "ses_existing" } });
    expect(server.calls.filter((call) => call.method !== "GET")).toHaveLength(0);
  });

  it("rejects missing, child, already-linked and busy-switch sessions while leaving old sessions intact", async () => {
    const first = await campaign("First Crown");
    const second = await campaign("Second Crown");
    server.state.sessions.set("ses_child", { id: "ses_child", parentID: "ses_parent" });
    const service = makeService();

    await expect(
      service.linkSession(first, { mode: "existing", sessionId: "ses_missing" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      service.linkSession(first, { mode: "existing", sessionId: "ses_child" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    server.state.sessions.set("ses_shared", { id: "ses_shared" });
    await saveCampaignChatSession(testDb.handle.db, first.id, "ses_shared");
    await expect(
      service.linkSession(second, { mode: "existing", sessionId: "ses_shared" }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "This OpenCode session is already linked to another campaign.",
    });

    const switching = await campaign("Switching Crown");
    server.state.sessions.set("ses_current", { id: "ses_current" });
    server.state.sessions.set("ses_other", { id: "ses_other" });
    await saveCampaignChatSession(testDb.handle.db, switching.id, "ses_current");
    server.state.active = { ses_current: { type: "running" } };
    await expect(
      service.linkSession(switching, { mode: "existing", sessionId: "ses_other" }),
    ).rejects.toMatchObject({
      code: "CONFLICT",
      message: "Stop the current chat before changing its linked session.",
    });
    await expect(service.linkSession(switching, { mode: "new" })).rejects.toMatchObject({
      code: "CONFLICT",
      message: "Stop the current chat before starting a new session.",
    });
    server.state.active = {};

    const switched = await service.linkSession(switching, {
      mode: "existing",
      sessionId: "ses_other",
    });
    expect(switched.session?.id).toBe("ses_other");
    expect(server.state.sessions.has("ses_current")).toBe(true);

    server.state.nextSessionId = "ses_brand_new";
    const created = await service.linkSession(switching, { mode: "new" });
    expect(created.session?.id).toBe("ses_brand_new");
    expect(server.state.sessions.has("ses_other")).toBe(true);

    const concurrentA = await campaign("Concurrent A");
    const concurrentB = await campaign("Concurrent B");
    server.state.sessions.set("ses_contended", { id: "ses_contended" });
    const results = await Promise.allSettled([
      service.linkSession(concurrentA, { mode: "existing", sessionId: "ses_contended" }),
      service.linkSession(concurrentB, { mode: "existing", sessionId: "ses_contended" }),
    ]);
    expect(results[0]?.status).toBe("fulfilled");
    expect(results[1]).toMatchObject({
      status: "rejected",
      reason: { code: "CONFLICT" },
    });
  });

  it("creates and persists one dedicated OpenCode session per campaign when requested", async () => {
    const chatCampaign = await campaign();
    server.state.nextSessionId = "ses_campaign";
    server.state.messages = [
      { id: "msg_u", type: "user", text: "Start", time: { created: 1 } },
      {
        id: "msg_a",
        type: "assistant",
        time: { created: 2 },
        content: [{ type: "text", text: "Ready" }],
      },
    ];
    server.state.permissions = [
      {
        id: "per_1",
        sessionID: "ses_campaign",
        action: "roleplay_image_attach",
        resources: ["https://example.com"],
        message: "Approve art",
      },
    ];
    server.state.forms = [sampleForm];
    server.state.active = { ses_campaign: { type: "running" } };
    const service = makeService();

    const state = await service.linkSession(chatCampaign, { mode: "new" });
    expect(state).toEqual({
      session: {
        id: "ses_campaign",
        title: "Chat: Chat Crown",
        agent: "roleplay",
        model: { providerID: "test-provider", id: "test-model" },
      },
      messages: [
        { id: "msg_u", role: "user", text: "Start", createdAt: 1 },
        { id: "msg_a", role: "assistant", text: "Ready", createdAt: 2 },
      ],
      permissions: [
        {
          id: "per_1",
          action: "roleplay_image_attach",
          resources: ["https://example.com"],
          message: "Approve art",
        },
      ],
      forms: [{ id: "frm_1", title: "Question", fields: sampleForm.fields }],
      running: true,
    });
    expect(
      server.calls.filter((call) => call.method === "POST" && call.path === "/api/session"),
    ).toHaveLength(1);
    const createCall = server.calls.find(
      (call) => call.method === "POST" && call.path === "/api/session",
    );
    expect(createCall?.body).toMatchObject({
      title: "Chat: Chat Crown",
      agent: "roleplay",
      location: { directory: workspaceDir },
      metadata: {
        kind: "roleplayCampaign",
        campaignId: chatCampaign.id,
        campaignSlug: chatCampaign.slug,
      },
    });
    const syntheticCall = server.calls.find((call) => call.path.endsWith("/synthetic"));
    expect(syntheticCall?.body).toMatchObject({
      description: "Campaign scope",
      metadata: { kind: "roleplayCampaignBinding" },
      resume: false,
    });
    expect(
      (await getCampaignChatSession(testDb.handle.db, chatCampaign.id))?.opencodeSessionId,
    ).toBe("ses_campaign");

    await service.state(chatCampaign);
    expect(
      server.calls.filter((call) => call.method === "POST" && call.path === "/api/session"),
    ).toHaveLength(1);
  });

  it("maps minimal session metadata and recovers deleted OpenCode sessions", async () => {
    const chatCampaign = await campaign("Minimal Crown");
    server.state.sessions.set("ses_existing", { id: "ses_existing" });
    await saveCampaignChatSession(testDb.handle.db, chatCampaign.id, "ses_existing");
    const service = makeService();
    const initial = await service.state(chatCampaign);
    expect(initial.session).toEqual({
      id: "ses_existing",
      title: null,
      agent: null,
      model: null,
    });

    server.state.sessions.delete("ses_existing");
    server.state.nextSessionId = "ses_replacement";
    const replaced = await service.state(chatCampaign);
    expect(replaced.session?.id).toBe("ses_replacement");
    expect(
      (await getCampaignChatSession(testDb.handle.db, chatCampaign.id))?.opencodeSessionId,
    ).toBe("ses_replacement");
  });

  it("coalesces concurrent deleted-session recovery and reports truncated histories", async () => {
    const chatCampaign = await campaign("Concurrent Crown");
    await saveCampaignChatSession(testDb.handle.db, chatCampaign.id, "ses_deleted");
    server.state.nextSessionId = "ses_concurrent";
    const service = makeService({ maxMessagePages: 1 });
    server.state.messagePages = {
      "": {
        data: [{ id: "m1", type: "user", text: "Hi", time: { created: 1 } }],
        cursor: { next: "next" },
      },
    };
    const [one, two] = await Promise.all([
      service.state(chatCampaign),
      service.state(chatCampaign),
    ]);
    expect(one.session?.id).toBe("ses_concurrent");
    expect(two.session?.id).toBe("ses_concurrent");
    expect(one.truncated).toEqual(["messages"]);
    expect(
      server.calls.filter((call) => call.method === "POST" && call.path === "/api/session"),
    ).toHaveLength(1);
  });

  it("lists root OpenCode sessions with link status, activity and pagination", async () => {
    const linked = await campaign("Linked Crown");
    await saveCampaignChatSession(testDb.handle.db, linked.id, "ses_linked");
    server.state.sessions.set("ses_linked", {
      id: "ses_linked",
      title: "Linked campaign",
      agent: "roleplay",
      model: { providerID: "provider", id: "model" },
      location: { directory: "/campaigns" },
      time: { created: 100, updated: 200 },
    });
    server.state.sessions.set("ses_bare", { id: "ses_bare" });
    server.state.active = { ses_linked: { type: "running" } };
    const service = makeService();
    intercept = (_req, res, url) => {
      if (url.pathname !== "/api/session") return false;
      const search = url.searchParams.get("search");
      const cursor = url.searchParams.get("cursor");
      res.writeHead(200, { "content-type": "application/json" });
      if (search) {
        res.end(
          JSON.stringify({
            data: [server.state.sessions.get("ses_linked")],
            cursor: { next: "next-search" },
          }),
        );
        return true;
      }
      if (cursor) {
        res.end(
          JSON.stringify({
            data: [server.state.sessions.get("ses_bare")],
            cursor: { next: null },
          }),
        );
        return true;
      }
      res.end(
        JSON.stringify({
          data: [...server.state.sessions.values()],
          cursor: { next: "next-page" },
        }),
      );
      return true;
    };

    const firstPage = await service.listSessions({ limit: 5 });
    expect(firstPage).toEqual({
      sessions: [
        {
          id: "ses_linked",
          title: "Linked campaign",
          agent: "roleplay",
          model: { providerID: "provider", id: "model" },
          createdAt: 100,
          updatedAt: 200,
          directory: "/campaigns",
          running: true,
          linkedCampaign: { slug: linked.slug, name: linked.name },
        },
        {
          id: "ses_bare",
          title: null,
          agent: null,
          model: null,
          createdAt: 0,
          updatedAt: 0,
          directory: null,
          running: false,
          linkedCampaign: null,
        },
      ],
      nextCursor: "next-page",
    });
    const firstCall = server.calls.filter((call) => call.path === "/api/session").at(-1);
    expect(firstCall?.query.get("limit")).toBe("5");
    expect(firstCall?.query.get("search")).toBeNull();
    expect(firstCall?.query.get("cursor")).toBeNull();

    const searched = await service.listSessions({ q: "linked", cursor: "cursor-1" });
    expect(searched.sessions.map((session) => session.id)).toEqual(["ses_linked"]);
    expect(searched.nextCursor).toBe("next-search");
    const searchCall = server.calls.filter((call) => call.path === "/api/session").at(-1);
    expect(searchCall?.query.get("search")).toBe("linked");
    expect(searchCall?.query.get("cursor")).toBe("cursor-1");

    const nextPage = await service.listSessions({ cursor: "next-page" });
    expect(nextPage.sessions.map((session) => session.id)).toEqual(["ses_bare"]);
    expect(nextPage.nextCursor).toBeNull();
  });

  it("sends prompts, rejects concurrent sends, interrupts and answers asks", async () => {
    const chatCampaign = await campaign("Action Crown");
    server.state.sessions.set("ses_actions", { id: "ses_actions" });
    await saveCampaignChatSession(testDb.handle.db, chatCampaign.id, "ses_actions");
    const service = makeService();
    await service.state(chatCampaign);

    await expect(service.send(chatCampaign, { text: "  Continue  " })).resolves.toEqual({
      accepted: true,
      messageId: "msg_user_new",
      createdAt: 1234,
    });
    const promptCall = server.calls.find((call) => call.path.endsWith("/prompt"));
    expect(promptCall?.body).toEqual({ text: "Continue" });

    server.state.active = { ses_actions: { type: "running" } };
    await expect(service.send(chatCampaign, { text: "Again" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(service.send(chatCampaign, { text: "   " })).rejects.toThrow();
    server.state.active = {};

    await expect(service.interrupt(chatCampaign)).resolves.toEqual({ interrupted: true });
    await expect(
      service.replyPermission(chatCampaign, "per_1", { decision: "always" }),
    ).resolves.toEqual({ ok: true });
    await expect(
      service.replyForm(chatCampaign, "frm_1", { answer: { q0: "Blue" } }),
    ).resolves.toEqual({ ok: true });
    await expect(service.cancelForm(chatCampaign, "frm_1", {})).resolves.toEqual({ ok: true });
    await expect(
      service.cancelForm(chatCampaign, "frm_1", { message: "No thanks" }),
    ).resolves.toEqual({ ok: true });
    expect(
      server.calls
        .filter((call) => call.method === "DELETE")
        .at(-1)
        ?.query.get("message"),
    ).toBe("No thanks");
  });

  it("streams mapped campaign events and filters other sessions", async () => {
    const chatCampaign = await campaign("Stream Crown");
    server.state.sessions.set("ses_stream", { id: "ses_stream" });
    await saveCampaignChatSession(testDb.handle.db, chatCampaign.id, "ses_stream");
    const service = makeService();
    server.state.sse = (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write('data: {"type":"session.execution.started","data":{"sessionID":"ses_stream"}}\n\n');
      res.write(
        'data: {"type":"session.text.delta","data":{"sessionID":"ses_stream","assistantMessageID":"msg_a","delta":"Hi"}}\n\n',
      );
      res.write(
        'data: {"type":"session.text.delta","data":{"sessionID":"other","assistantMessageID":"msg_b","delta":"No"}}\n\n',
      );
      res.write(
        'data: {"type":"session.execution.succeeded","data":{"sessionID":"ses_stream"}}\n\n',
      );
      res.end();
    };
    const events = [];
    for await (const event of service.events(chatCampaign)) events.push(event);
    expect(events).toEqual([
      { type: "status", running: true },
      { type: "text", messageId: "msg_a", delta: "Hi" },
      { type: "status", running: false, outcome: "succeeded" },
    ]);
  });

  it("translates OpenCode failures into safe chat errors and retries failed connections", async () => {
    const chatCampaign = await campaign("Failure Crown");
    server.state.sessions.set("ses_failure", { id: "ses_failure" });
    await saveCampaignChatSession(testDb.handle.db, chatCampaign.id, "ses_failure");
    const unauthorized = makeService({
      connect: async () => ({ baseUrl: server.url, password: "wrong" }),
    });
    await expect(unauthorized.state(chatCampaign)).rejects.toThrow(/authentication failed/i);

    intercept = (_req, res, url) => {
      if (url.pathname === "/api/session/ses_failure") {
        res.writeHead(403, { "content-type": "application/json" });
        res.end("{}");
        return true;
      }
      return false;
    };
    const forbidden = makeService();
    await expect(forbidden.state(chatCampaign)).rejects.toBeInstanceOf(ChatUnavailableError);
    intercept = (_req, res, url) => {
      if (url.pathname === "/api/session/ses_failure") {
        res.writeHead(500, { "content-type": "application/json" });
        res.end("{}");
        return true;
      }
      return false;
    };
    await expect(forbidden.state(chatCampaign)).rejects.toThrow(/chat is unavailable/i);
    intercept = undefined;

    const unknown = makeService({
      connect: async () => {
        throw new Error("connect exploded");
      },
    });
    await expect(unknown.events(chatCampaign).next()).rejects.toThrow("connect exploded");

    let attempts = 0;
    const retrying = makeService({
      connect: async () => {
        attempts += 1;
        if (attempts === 1) throw new ChatUnavailableError("OpenCode CLI was not found.");
        return { baseUrl: server.url, password: server.password };
      },
    });
    await expect(retrying.state(chatCampaign)).rejects.toBeInstanceOf(ChatUnavailableError);
    await expect(retrying.state(chatCampaign)).resolves.toMatchObject({
      session: { id: "ses_failure" },
    });
    expect(attempts).toBe(2);
  });

  it("closes optional connections", async () => {
    const closeConnection = vi.fn(async () => undefined);
    await makeService({ closeConnection }).close();
    expect(closeConnection).toHaveBeenCalledTimes(1);
    await makeService().close();
  });
});
