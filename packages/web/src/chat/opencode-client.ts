export interface OpenCodeConnection {
  baseUrl: string;
  password: string;
}

export interface OpenCodeCreateSessionInput {
  title: string;
  agent: string;
  location: { directory: string };
  metadata?: Record<string, unknown>;
}

export interface OpenCodeModelRef {
  providerID: string;
  id: string;
  variant?: string;
}

export interface OpenCodeSession {
  id: string;
  parentID?: string | null;
  title?: string | null;
  agent?: string | null;
  model?: OpenCodeModelRef | null;
  location?: { directory?: string } | null;
  metadata?: Record<string, unknown> | null;
  time?: {
    created?: number;
    updated?: number;
    archived?: number;
    busy?: number;
    idle?: number;
  };
}

export interface OpenCodeSessionListQuery {
  search?: string;
  limit?: number;
  cursor?: string;
}

export interface OpenCodeSessionPage {
  sessions: OpenCodeSession[];
  nextCursor: string | null;
}

export interface OpenCodeSyntheticInput {
  text: string;
  description?: string;
  metadata?: Record<string, unknown>;
  resume?: boolean;
}

export interface OpenCodePromptResult {
  id: string;
  time: { created: number };
}

export interface OpenCodeMessagePart {
  type?: string;
  text?: string;
  id?: string;
  name?: string;
  state?: { status?: string };
}

export interface OpenCodeMessage {
  id: string;
  type: string;
  text?: string;
  time?: { created?: number };
  content?: OpenCodeMessagePart[];
}

export interface OpenCodeMessagePage {
  messages: OpenCodeMessage[];
  truncated: boolean;
}

export interface OpenCodePermission {
  id: string;
  sessionID: string;
  action: string;
  resources: string[];
  message?: string | null;
}

export interface OpenCodeFormOption {
  value: string;
  label: string;
  description?: string;
}

export interface OpenCodeFormField {
  key: string;
  type: "string" | "number" | "integer" | "boolean" | "multiselect" | "external";
  title?: string;
  description?: string;
  required?: boolean;
  hidden?: boolean;
  options?: OpenCodeFormOption[];
  custom?: boolean;
  placeholder?: string;
  format?: "email" | "uri" | "date" | "date-time";
  url?: string;
}

export interface OpenCodeForm {
  id: string;
  sessionID: string;
  title: string;
  fields: OpenCodeFormField[];
}

export interface OpenCodeEvent {
  type: string;
  data?: Record<string, unknown>;
}

export interface OpenCodeInterruptResult {
  interrupted: boolean;
}

export class OpenCodeError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`OpenCode request failed with HTTP ${status}.`);
    this.name = "OpenCodeError";
    this.status = status;
  }
}

const REQUEST_TIMEOUT_MS = 15_000;
const MESSAGE_PAGE_LIMIT = 200;

function isOpenCodeEvent(value: unknown): value is OpenCodeEvent {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { type?: unknown }).type === "string"
  );
}

export class OpenCodeClient {
  private readonly baseUrl: string;
  private readonly authorization: string;

  constructor(
    connection: OpenCodeConnection,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.baseUrl = connection.baseUrl.replace(/\/+$/, "");
    this.authorization = `Basic ${Buffer.from(`opencode:${connection.password}`).toString("base64")}`;
  }

  private async request(
    path: string,
    init: RequestInit = {},
    allowNotFound = false,
  ): Promise<Response> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: this.authorization,
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok && !(allowNotFound && response.status === 404)) {
      throw new OpenCodeError(response.status);
    }
    return response;
  }

  private async json<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await this.request(path, init);
    return (await response.json()) as T;
  }

  private async discard(path: string, init: RequestInit = {}): Promise<void> {
    const response = await this.request(path, init);
    await response.arrayBuffer();
  }

  async info(timeoutMs = REQUEST_TIMEOUT_MS): Promise<{ version: string }> {
    return this.json<{ version: string }>("/api/info", {
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  async createSession(input: OpenCodeCreateSessionInput): Promise<OpenCodeSession> {
    const result = await this.json<{ data: OpenCodeSession }>("/api/session", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return result.data;
  }

  async getSession(sessionId: string): Promise<OpenCodeSession | null> {
    const response = await this.request(`/api/session/${encodeURIComponent(sessionId)}`, {}, true);
    if (response.status === 404) return null;
    return ((await response.json()) as { data: OpenCodeSession }).data;
  }

  async listSessions(query: OpenCodeSessionListQuery = {}): Promise<OpenCodeSessionPage> {
    const params = new URLSearchParams({
      order: "desc",
      parentID: "null",
      archived: "false",
      limit: String(query.limit ?? 20),
    });
    if (query.search) params.set("search", query.search);
    if (query.cursor) params.set("cursor", query.cursor);
    const result = await this.json<{
      data: OpenCodeSession[];
      cursor?: { next?: string | null };
    }>(`/api/session?${params.toString()}`);
    return {
      sessions: result.data,
      nextCursor: result.cursor?.next ?? null,
    };
  }

  async synthetic(sessionId: string, input: OpenCodeSyntheticInput): Promise<void> {
    await this.discard(`/api/session/${encodeURIComponent(sessionId)}/synthetic`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async prompt(sessionId: string, text: string): Promise<OpenCodePromptResult> {
    const result = await this.json<{ data: OpenCodePromptResult }>(
      `/api/session/${encodeURIComponent(sessionId)}/prompt`,
      { method: "POST", body: JSON.stringify({ text }) },
    );
    return result.data;
  }

  async messages(sessionId: string, maxPages = 5): Promise<OpenCodeMessagePage> {
    let path = `/api/session/${encodeURIComponent(sessionId)}/message?order=asc&limit=${MESSAGE_PAGE_LIMIT}`;
    const messages: OpenCodeMessage[] = [];
    for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
      const page = await this.json<{
        data: OpenCodeMessage[];
        cursor?: { next?: string | null };
      }>(path);
      messages.push(...page.data);
      const next = page.cursor?.next;
      if (!next) return { messages, truncated: false };
      if (pageIndex === maxPages - 1) return { messages, truncated: true };
      path = `/api/session/${encodeURIComponent(sessionId)}/message?limit=${MESSAGE_PAGE_LIMIT}&cursor=${encodeURIComponent(next)}`;
    }
    return { messages, truncated: false };
  }

  async activeSessions(): Promise<Record<string, unknown>> {
    const result = await this.json<{ data: Record<string, unknown> }>("/api/session/active");
    return result.data;
  }

  async interrupt(sessionId: string): Promise<OpenCodeInterruptResult> {
    return this.json<OpenCodeInterruptResult>(
      `/api/session/${encodeURIComponent(sessionId)}/interrupt`,
      { method: "POST" },
    );
  }

  async permissions(sessionId: string): Promise<OpenCodePermission[]> {
    const result = await this.json<{ data: OpenCodePermission[] }>(
      `/api/session/${encodeURIComponent(sessionId)}/permission`,
    );
    return result.data;
  }

  async replyPermission(
    sessionId: string,
    requestId: string,
    decision: "once" | "always" | "reject",
  ): Promise<void> {
    await this.discard(
      `/api/session/${encodeURIComponent(sessionId)}/permission/${encodeURIComponent(requestId)}/reply`,
      { method: "POST", body: JSON.stringify({ decision }) },
    );
  }

  async forms(sessionId: string): Promise<OpenCodeForm[]> {
    const result = await this.json<{ data: OpenCodeForm[] }>(
      `/api/session/${encodeURIComponent(sessionId)}/form`,
    );
    return result.data;
  }

  async replyForm(
    sessionId: string,
    formId: string,
    answer: Record<string, string | number | boolean | string[]>,
  ): Promise<void> {
    await this.discard(
      `/api/session/${encodeURIComponent(sessionId)}/form/${encodeURIComponent(formId)}/reply`,
      { method: "POST", body: JSON.stringify({ answer }) },
    );
  }

  async cancelForm(sessionId: string, formId: string, message?: string): Promise<void> {
    const query = message ? `?message=${encodeURIComponent(message)}` : "";
    await this.discard(
      `/api/session/${encodeURIComponent(sessionId)}/form/${encodeURIComponent(formId)}${query}`,
      { method: "DELETE" },
    );
  }

  async *streamEvents(signal?: AbortSignal): AsyncGenerator<OpenCodeEvent> {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/event`, {
        headers: { authorization: this.authorization, accept: "text/event-stream" },
        ...(signal ? { signal } : {}),
      });
      if (!response.ok) throw new OpenCodeError(response.status);
      if (!response.body) throw new OpenCodeError(0);
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let separator = buffer.indexOf("\n\n");
        while (separator >= 0) {
          const frame = buffer.slice(0, separator);
          buffer = buffer.slice(separator + 2);
          const data = frame
            .split("\n")
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trimStart())
            .join("\n");
          if (data) {
            try {
              const parsed: unknown = JSON.parse(data);
              if (isOpenCodeEvent(parsed)) yield parsed;
            } catch {
              // Ignore malformed or heartbeat frames.
            }
          }
          separator = buffer.indexOf("\n\n");
        }
      }
    } catch (error) {
      if (signal?.aborted) return;
      throw error;
    } finally {
      reader?.releaseLock();
    }
  }
}
