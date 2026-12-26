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
  it("creates and persists one OpenCode session per campaign and returns chat state", async () => {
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

    const state = await service.state(chatCampaign);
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
    expect(replaced.session.id).toBe("ses_replacement");
    expect(
      (await getCampaignChatSession(testDb.handle.db, chatCampaign.id))?.opencodeSessionId,
    ).toBe("ses_replacement");
  });

  it("coalesces concurrent session creation and reports truncated histories", async () => {
    const chatCampaign = await campaign("Concurrent Crown");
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
    expect(one.session.id).toBe("ses_concurrent");
    expect(two.session.id).toBe("ses_concurrent");
    expect(one.truncated).toEqual(["messages"]);
    expect(
      server.calls.filter((call) => call.method === "POST" && call.path === "/api/session"),
    ).toHaveLength(1);
  });

  it("sends prompts, rejects concurrent sends, interrupts and answers asks", async () => {
    const chatCampaign = await campaign("Action Crown");
    server.state.nextSessionId = "ses_actions";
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
    server.state.nextSessionId = "ses_stream";
    const service = makeService();
    await service.state(chatCampaign);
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
    const unauthorized = makeService({
      connect: async () => ({ baseUrl: server.url, password: "wrong" }),
    });
    await expect(unauthorized.state(chatCampaign)).rejects.toThrow(/authentication failed/i);

    intercept = (_req, res, url) => {
      if (url.pathname === "/api/session" && url.search === "") {
        res.writeHead(403, { "content-type": "application/json" });
        res.end("{}");
        return true;
      }
      return false;
    };
    const forbidden = makeService();
    await expect(forbidden.state(chatCampaign)).rejects.toBeInstanceOf(ChatUnavailableError);
    intercept = (_req, res, url) => {
      if (url.pathname === "/api/session") {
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
    server.state.nextSessionId = "ses_retry";
    await expect(retrying.state(chatCampaign)).rejects.toBeInstanceOf(ChatUnavailableError);
    await expect(retrying.state(chatCampaign)).resolves.toMatchObject({
      session: { id: "ses_retry" },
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
