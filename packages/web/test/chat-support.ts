import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface MockOpenCodeCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

export interface MockOpenCodeState {
  sessions: Map<string, Record<string, unknown>>;
  nextSessionId: string;
  messages: Record<string, unknown>[];
  messagePages: Record<
    string,
    { data: Record<string, unknown>[]; cursor: { next: string | null } }
  >;
  active: Record<string, Record<string, unknown>>;
  permissions: Record<string, unknown>[];
  forms: Record<string, unknown>[];
  sse: (req: IncomingMessage, res: ServerResponse) => void;
}

export interface MockOpenCodeServer {
  url: string;
  password: string;
  state: MockOpenCodeState;
  calls: MockOpenCodeCall[];
  close: () => Promise<void>;
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk as Buffer));
  if (chunks.length === 0) return undefined;
  const text = Buffer.concat(chunks).toString("utf8");
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

export type MockOpenCodeIntercept = (
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  body: unknown,
) => boolean | Promise<boolean>;

export async function startMockOpenCode(
  options: {
    password?: string;
    version?: string;
    onRequest?: MockOpenCodeIntercept;
  } = {},
): Promise<MockOpenCodeServer> {
  const password = options.password ?? "test-password";
  const expectedAuth = `Basic ${Buffer.from(`opencode:${password}`).toString("base64")}`;
  const calls: MockOpenCodeCall[] = [];
  const state: MockOpenCodeState = {
    sessions: new Map(),
    nextSessionId: "ses_created",
    messages: [],
    messagePages: {},
    active: {},
    permissions: [],
    forms: [],
    sse: (_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end();
    },
  };
  const server = createServer((req, res) => {
    void (async () => {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const body = method === "GET" || method === "DELETE" ? undefined : await readBody(req);
      calls.push({ method, path: url.pathname, query: url.searchParams, body });
      if (req.headers.authorization !== expectedAuth) {
        sendJson(res, 401, { error: "Unauthorized" });
        return;
      }
      if (options.onRequest && (await options.onRequest(req, res, url, body))) return;
      const path = url.pathname;
      if (method === "GET" && path === "/api/info") {
        sendJson(res, 200, { version: options.version ?? "2.4.2" });
        return;
      }
      if (method === "POST" && path === "/api/session") {
        const input = (body ?? {}) as Record<string, unknown>;
        const session: Record<string, unknown> = {
          id: state.nextSessionId,
          title: input.title,
          agent: input.agent,
          model: { providerID: "test-provider", id: "test-model" },
          time: { created: 1000, updated: 1000 },
        };
        state.sessions.set(state.nextSessionId, session);
        sendJson(res, 200, { data: session });
        return;
      }
      if (method === "GET" && path === "/api/session/active") {
        sendJson(res, 200, { data: state.active });
        return;
      }
      if (method === "GET" && path === "/api/session") {
        sendJson(res, 200, {
          data: [...state.sessions.values()],
          cursor: { next: null },
        });
        return;
      }
      const sessionMatch = /^\/api\/session\/([^/]+)$/.exec(path);
      if (method === "GET" && sessionMatch) {
        const session = state.sessions.get(decodeURIComponent(sessionMatch[1]!));
        if (!session) {
          sendJson(res, 404, { error: "Session not found" });
          return;
        }
        sendJson(res, 200, { data: session });
        return;
      }
      const suffixMatch = /^\/api\/session\/([^/]+)\/(.+)$/.exec(path);
      if (suffixMatch) {
        const sessionId = decodeURIComponent(suffixMatch[1]!);
        const suffix = suffixMatch[2]!;
        if (method === "POST" && suffix === "synthetic") {
          sendJson(res, 200, { data: { id: "msg_synthetic" } });
          return;
        }
        if (method === "POST" && suffix === "prompt") {
          sendJson(res, 200, { data: { id: "msg_user_new", time: { created: 1234 } } });
          return;
        }
        if (method === "GET" && suffix === "message") {
          const cursor = url.searchParams.get("cursor") ?? "";
          const page = state.messagePages[cursor] ?? {
            data: state.messages,
            cursor: { next: null },
          };
          sendJson(res, 200, page);
          return;
        }
        if (method === "POST" && suffix === "interrupt") {
          sendJson(res, 200, { interrupted: true });
          return;
        }
        if (method === "GET" && suffix === "permission") {
          sendJson(res, 200, { data: state.permissions });
          return;
        }
        if (method === "POST" && /^permission\/[^/]+\/reply$/.test(suffix)) {
          res.writeHead(204);
          res.end();
          return;
        }
        if (method === "GET" && suffix === "form") {
          sendJson(res, 200, { data: state.forms });
          return;
        }
        if (method === "POST" && /^form\/[^/]+\/reply$/.test(suffix)) {
          res.writeHead(204);
          res.end();
          return;
        }
        if (method === "DELETE" && /^form\/[^/]+$/.test(suffix)) {
          res.writeHead(204);
          res.end();
          return;
        }
        void sessionId;
      }
      if (method === "GET" && path === "/api/event") {
        state.sse(req, res);
        return;
      }
      sendJson(res, 404, { error: "Not found" });
    })();
  });
  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    password,
    state,
    calls,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    },
  };
}
