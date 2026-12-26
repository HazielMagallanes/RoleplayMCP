import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OpenCodeClient, OpenCodeError, type OpenCodeEvent } from "../src/chat/opencode-client.js";
import {
  startMockOpenCode,
  type MockOpenCodeIntercept,
  type MockOpenCodeServer,
} from "./chat-support.js";

let server: MockOpenCodeServer;
let client: OpenCodeClient;
let intercept: MockOpenCodeIntercept | undefined;

beforeAll(async () => {
  server = await startMockOpenCode({
    onRequest: (req, res, url, body) => intercept?.(req, res, url, body) ?? false,
  });
  client = new OpenCodeClient({ baseUrl: `${server.url}/`, password: server.password });
});

afterAll(async () => {
  await server.close();
});

beforeEach(() => {
  server.state.sessions.clear();
  server.state.nextSessionId = "ses_created";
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

describe("OpenCodeClient", () => {
  it("reads info and creates, fetches and misses sessions", async () => {
    await expect(client.info()).resolves.toEqual({ version: "2.4.2" });

    const created = await client.createSession({
      title: "Campaign chat",
      agent: "roleplay",
      location: { directory: "/tmp" },
      metadata: { campaign: "demo" },
    });
    expect(created).toMatchObject({
      id: "ses_created",
      title: "Campaign chat",
      agent: "roleplay",
    });
    expect(await client.getSession("ses_created")).toMatchObject({ id: "ses_created" });
    expect(await client.getSession("ses_missing")).toBeNull();

    const badAuth = new OpenCodeClient({ baseUrl: server.url, password: "wrong" });
    await expect(badAuth.info()).rejects.toMatchObject({
      name: "OpenCodeError",
      status: 401,
    });
  });

  it("lists root sessions with pagination, ordering and search filters", async () => {
    server.state.sessions.set("ses_old", {
      id: "ses_old",
      title: "Old campaign",
      time: { created: 1, updated: 2 },
    });
    await expect(client.listSessions()).resolves.toEqual({
      sessions: [
        {
          id: "ses_old",
          title: "Old campaign",
          time: { created: 1, updated: 2 },
        },
      ],
      nextCursor: null,
    });
    const defaultCall = server.calls.at(-1);
    expect(defaultCall?.path).toBe("/api/session");
    expect(defaultCall?.query.get("order")).toBe("desc");
    expect(defaultCall?.query.get("parentID")).toBe("null");
    expect(defaultCall?.query.get("archived")).toBe("false");
    expect(defaultCall?.query.get("limit")).toBe("20");
    expect(defaultCall?.query.get("search")).toBeNull();
    expect(defaultCall?.query.get("cursor")).toBeNull();

    intercept = (_req, res, _url) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          data: [{ id: "ses_next", title: "Harbor" }],
          cursor: { next: "cursor-2" },
        }),
      );
      return true;
    };
    await expect(
      client.listSessions({ search: "harbor", limit: 5, cursor: "cursor-1" }),
    ).resolves.toEqual({
      sessions: [{ id: "ses_next", title: "Harbor" }],
      nextCursor: "cursor-2",
    });
    const filteredCall = server.calls.at(-1);
    expect(filteredCall?.query.get("limit")).toBe("5");
    expect(filteredCall?.query.get("search")).toBe("harbor");
    expect(filteredCall?.query.get("cursor")).toBe("cursor-1");
  });

  it("covers prompts, interrupts, permissions and forms", async () => {
    server.state.sessions.set("ses_1", { id: "ses_1" });
    server.state.active = { ses_1: { type: "running" } };
    server.state.permissions = [
      { id: "per_1", sessionID: "ses_1", action: "read", resources: ["file"] },
    ];
    server.state.forms = [{ id: "frm_1", sessionID: "ses_1", title: "Pick", fields: [] }];

    await client.synthetic("ses_1", {
      text: "Campaign scope",
      description: "Scope",
      metadata: { kind: "binding" },
      resume: false,
    });
    await expect(client.prompt("ses_1", "Continue")).resolves.toEqual({
      id: "msg_user_new",
      time: { created: 1234 },
    });
    await expect(client.activeSessions()).resolves.toEqual({ ses_1: { type: "running" } });
    await expect(client.interrupt("ses_1")).resolves.toEqual({ interrupted: true });
    await expect(client.permissions("ses_1")).resolves.toEqual(server.state.permissions);
    await client.replyPermission("ses_1", "per_1", "once");
    await expect(client.forms("ses_1")).resolves.toEqual(server.state.forms);
    await client.replyForm("ses_1", "frm_1", { q0: "Blue" });
    await client.cancelForm("ses_1", "frm_1");
    await client.cancelForm("ses_1", "frm_1", "not now");

    expect(server.calls.find((call) => call.path.endsWith("/prompt"))?.body).toEqual({
      text: "Continue",
    });
    const replies = server.calls.filter((call) => call.path.includes("/permission/"));
    expect(replies[0]?.body).toEqual({ decision: "once" });
    const formReplies = server.calls.filter(
      (call) => call.path.includes("/form/") && call.path.endsWith("/reply"),
    );
    expect(formReplies[0]?.body).toEqual({ answer: { q0: "Blue" } });
    const cancels = server.calls.filter((call) => call.method === "DELETE");
    expect(cancels.map((call) => call.query.get("message"))).toEqual([null, "not now"]);
  });

  it("paginates messages and flags truncated histories", async () => {
    const first = { id: "msg_1", type: "user", text: "One", time: { created: 1 } };
    const second = { id: "msg_2", type: "assistant", text: "Two", time: { created: 2 } };
    server.state.messagePages = {
      "": { data: [first], cursor: { next: "cursor-2" } },
      "cursor-2": { data: [second], cursor: { next: null } },
    };
    await expect(client.messages("ses_1")).resolves.toEqual({
      messages: [first, second],
      truncated: false,
    });
    expect(server.calls.at(-1)?.query.get("cursor")).toBe("cursor-2");

    await expect(client.messages("ses_1", 0)).resolves.toEqual({
      messages: [],
      truncated: false,
    });

    await expect(client.messages("ses_1", 1)).resolves.toEqual({
      messages: [first],
      truncated: true,
    });

    intercept = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [first] }));
      return true;
    };
    await expect(client.messages("ses_1")).resolves.toEqual({
      messages: [first],
      truncated: false,
    });
  });

  it("streams SSE events, ignoring heartbeats and malformed frames", async () => {
    const events: OpenCodeEvent[] = [];
    server.state.sse = (req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      void req;
      res.write(": heartbeat\n\n");
      res.write("data: {broken json\n\n");
      res.write('data: {"type":"session.text.delta","data":{"delta":"A"}}\n\n');
      res.write('data: "not an object"\n\n');
      res.write('data: {"type":"session.execution.succeeded",');
      res.write('"data":{"sessionID":"ses_1"}}\n\n');
      res.end();
    };
    for await (const event of client.streamEvents()) events.push(event);
    expect(events).toEqual([
      { type: "session.text.delta", data: { delta: "A" } },
      { type: "session.execution.succeeded", data: { sessionID: "ses_1" } },
    ]);
  });

  it("handles stream errors and cancellation", async () => {
    intercept = (_req, res) => {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "boom" }));
      return true;
    };
    const failing = client.streamEvents();
    await expect(failing.next()).rejects.toMatchObject({ status: 500 });

    const noBody = new OpenCodeClient(
      { baseUrl: "http://127.0.0.1:1", password: "unused" },
      (async () => new Response(null, { status: 200 })) as typeof fetch,
    );
    await expect(noBody.streamEvents().next()).rejects.toMatchObject({ status: 0 });

    const controller = new AbortController();
    const aborted = new OpenCodeClient(
      { baseUrl: "http://127.0.0.1:1", password: "unused" },
      (async () => {
        controller.abort();
        throw new DOMException("Aborted", "AbortError");
      }) as typeof fetch,
    );
    const events: OpenCodeEvent[] = [];
    for await (const event of aborted.streamEvents(controller.signal)) events.push(event);
    expect(events).toEqual([]);

    const networkFailure = new OpenCodeClient(
      { baseUrl: "http://127.0.0.1:1", password: "unused" },
      (async () => {
        throw new Error("network down");
      }) as typeof fetch,
    );
    await expect(networkFailure.streamEvents().next()).rejects.toThrow("network down");
    intercept = undefined;
    await expect(client.info()).resolves.toEqual({ version: "2.4.2" });
    expect(new OpenCodeError(418).status).toBe(418);
  });
});
